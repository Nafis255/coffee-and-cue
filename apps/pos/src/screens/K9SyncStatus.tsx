import { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  Clock,
  KeyRound,
  Printer,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import {
  DEFAULT_PRINTER_CONFIG,
  getPrinterConfig,
  savePrinterConfig,
  type LocalPrinterConfig,
  type LocalUser,
  type OutboxMutation,
  type PosPrinterMode,
} from '../lib/db.js';
import {
  isQzTrayAvailable,
  isValidPrinterBridgeUrl,
  listAvailableQzPrinters,
  printSampleTestReceipt,
} from '../lib/receipt.js';
import { ManagerPinModal } from '../components/ManagerPinModal.js';
import type { PosNotifyInput } from '../components/PosToast.js';

const ACTIVITY_LABELS: Record<string, string> = {
  'shift.open': 'Buka Shift',
  'shift.cashMovement': 'Kas Masuk / Keluar Shift',
  'shift.close': 'Tutup Shift',
  'order.create': 'Buat Pesanan',
  'order.addItems': 'Tambah Item Pesanan',
  'order.voidItem': 'Batalkan Item',
  'order.applyDiscount': 'Terapkan Diskon',
  'order.pay': 'Pembayaran Pesanan',
  'order.void': 'Batalkan Pesanan',
  'order.split': 'Pisah Tagihan',
  'order.merge': 'Gabung Tagihan',
  'table.start': 'Mulai Meja Biliar',
  'table.extend': 'Perpanjang Waktu Meja',
  'table.move': 'Pindah Meja Biliar',
  'table.end': 'Akhiri Meja Biliar',
  'receipt.reprint': 'Cetak Ulang Struk',
};

function friendlySyncError(code?: string, message?: string): string {
  switch (code) {
    case 'SHIFT_NOT_OPEN':
      return 'Shift ini sudah ditutup atau belum dibuka di server.';
    case 'DEPENDENCY_REJECTED':
      return 'Menunggu aktivitas sebelumnya berhasil terkirim terlebih dahulu.';
    case 'TABLE_BUSY':
      return 'Meja sedang dipakai oleh sesi lain.';
    case 'ORDER_NOT_OPEN':
      return 'Pesanan sudah selesai atau dibatalkan sebelumnya.';
    case 'FORBIDDEN':
      return 'Memerlukan izin atau PIN Manajer/Pemilik.';
    case 'USER_INACTIVE':
      return 'Akun kasir sudah dinonaktifkan.';
    case 'PAYMENT_MISMATCH':
      return 'Nominal pembayaran tidak sesuai dengan total tagihan.';
    default:
      return message ?? 'Gagal dikirim ke server. Silakan coba kirim ulang.';
  }
}

interface K9SyncStatusProps {
  outbox: OutboxMutation[];
  users: LocalUser[];
  isOffline: boolean;
  deviceToken: string;
  lastSyncMessage: string | null;
  clockWarning: string | null;
  theme: 'night' | 'day';
  onSaveDeviceToken: (token: string) => Promise<void>;
  onSyncNow: () => Promise<void>;
  onRetryMutation: (mutationId: string, approver?: LocalUser) => Promise<void>;
  onClearRejected: () => Promise<void>;
  onForceDiscardDevice: (approver: LocalUser) => Promise<void>;
  onNotify?: (toast: PosNotifyInput) => void;
}

export function K9SyncStatus({
  outbox,
  users,
  isOffline,
  deviceToken,
  lastSyncMessage,
  clockWarning,
  theme,
  onSaveDeviceToken,
  onSyncNow,
  onRetryMutation,
  onClearRejected,
  onForceDiscardDevice,
  onNotify,
}: K9SyncStatusProps) {
  const isNight = theme === 'night';
  const [tokenInput, setTokenInput] = useState(deviceToken);
  const [showManagerSettings, setShowManagerSettings] = useState(!deviceToken);
  const [syncing, setSyncing] = useState(false);
  const [showDiscardModal, setShowDiscardModal] = useState(false);
  const [showSaveTokenModal, setShowSaveTokenModal] = useState(false);
  const [confirmClearRejected, setConfirmClearRejected] = useState(false);

  // Per-device thermal printer configuration (stored locally in IndexedDB meta)
  const [printerCfg, setPrinterCfg] = useState<LocalPrinterConfig>(DEFAULT_PRINTER_CONFIG);
  const [qzPrinters, setQzPrinters] = useState<string[]>([]);
  const [testingPrint, setTestingPrint] = useState(false);
  const [showPrinterAdvanced, setShowPrinterAdvanced] = useState(false);
  const [retryApproverTarget, setRetryApproverTarget] = useState<OutboxMutation | null>(null);

  useEffect(() => {
    void getPrinterConfig().then((cfg) => setPrinterCfg(cfg));
  }, []);

  const handleSavePrinter = async () => {
    if (printerCfg.mode === 'network' && !isValidPrinterBridgeUrl(printerCfg.networkEndpoint)) {
      onNotify?.({
        tone: 'warning',
        message:
          'Alamat jembatan printer harus diawali http:// atau https:// (contoh: http://127.0.0.1:9100/print).',
      });
      return;
    }
    const saved = await savePrinterConfig(printerCfg);
    setPrinterCfg(saved);
    onNotify?.({
      tone: 'success',
      message: 'Pengaturan printer untuk perangkat kasir ini berhasil disimpan.',
    });
  };

  const handleTestPrint = async () => {
    if (printerCfg.mode === 'network' && !isValidPrinterBridgeUrl(printerCfg.networkEndpoint)) {
      onNotify?.({
        tone: 'warning',
        message: 'Alamat jembatan printer tidak valid. Perbaiki URL sebelum menjalankan tes cetak.',
      });
      return;
    }
    setTestingPrint(true);
    try {
      const saved = await savePrinterConfig(printerCfg);
      setPrinterCfg(saved);
      await printSampleTestReceipt(saved);
      onNotify?.({
        tone: 'success',
        message:
          saved.mode === 'screen'
            ? 'Jendela pratinjau struk tes berhasil dibuka.'
            : 'Struk tes berhasil dikirim ke printer.',
      });
    } catch (err) {
      onNotify?.({
        tone: 'warning',
        message: err instanceof Error ? err.message : 'Gagal menjalankan tes cetak struk.',
      });
    } finally {
      setTestingPrint(false);
    }
  };

  const handleDiscoverQzPrinters = async () => {
    try {
      const list = await listAvailableQzPrinters();
      setQzPrinters(list);
      if (list[0] && !printerCfg.qzPrinterName.trim()) {
        setPrinterCfg((prev) => ({ ...prev, qzPrinterName: list[0]! }));
      }
      onNotify?.({
        tone: 'success',
        message:
          list.length > 0
            ? `Ditemukan ${list.length} printer di QZ Tray.`
            : 'QZ Tray aktif, namun belum ada daftar printer yang terpasang.',
      });
    } catch (err) {
      onNotify?.({
        tone: 'warning',
        message: err instanceof Error ? err.message : 'Gagal membaca daftar printer dari QZ Tray.',
      });
    }
  };

  const pending = outbox.filter((m) => m.status === 'pending');
  const applied = outbox.filter((m) => m.status === 'applied' || m.status === 'duplicate');
  const rejected = outbox.filter((m) => m.status === 'rejected');

  const handleSync = async () => {
    setSyncing(true);
    try {
      await onSyncNow();
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div className="mx-auto max-w-6xl p-4 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-semibold">Status Sinkronisasi Data</h1>
          <p className="text-xs opacity-70 mt-1">
            Seluruh transaksi disimpan aman di perangkat ini dan dikirim otomatis ke server saat terhubung ke internet.
          </p>
        </div>

        <button
          type="button"
          disabled={syncing || isOffline}
          onClick={handleSync}
          className="inline-flex items-center gap-2 rounded-full bg-[#D9A66C] px-5 py-2.5 text-xs font-bold text-[#1A100A] shadow-md transition hover:brightness-105 disabled:opacity-40 cursor-pointer"
        >
          <RefreshCw className={`h-4 w-4 ${syncing ? 'animate-spin' : ''}`} />
          <span>{syncing ? 'Menyinkronkan...' : 'Sinkronkan Sekarang'}</span>
        </button>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className={`rounded-3xl p-5 ${isNight ? 'pos-card-night' : 'pos-card-day'}`}>
          <div
            className={`flex items-center gap-2 text-xs font-semibold ${
              isNight ? 'text-amber-400' : 'text-amber-800'
            }`}
          >
            <Clock className="h-4 w-4" />
            <span>Menunggu Dikirim</span>
          </div>
          <div className="mt-2 text-3xl font-bold tabular-nums">{pending.length}</div>
        </div>
        <div className={`rounded-3xl p-5 ${isNight ? 'pos-card-night' : 'pos-card-day'}`}>
          <div
            className={`flex items-center gap-2 text-xs font-semibold ${
              isNight ? 'text-emerald-400' : 'text-emerald-800'
            }`}
          >
            <CheckCircle2 className="h-4 w-4" />
            <span>Berhasil Terkirim</span>
          </div>
          <div className="mt-2 text-3xl font-bold tabular-nums">{applied.length}</div>
        </div>
        <div className={`rounded-3xl p-5 ${isNight ? 'pos-card-night' : 'pos-card-day'}`}>
          <div
            className={`flex items-center gap-2 text-xs font-semibold ${
              isNight ? 'text-red-400' : 'text-red-800'
            }`}
          >
            <AlertCircle className="h-4 w-4" />
            <span>Gagal (Perlu Diperiksa)</span>
          </div>
          <div className="mt-2 text-3xl font-bold tabular-nums">{rejected.length}</div>
        </div>
      </div>

      {clockWarning && (
        <div
          className={`rounded-2xl border px-4 py-3 text-xs font-semibold flex items-center gap-2 ${
            isNight
              ? 'border-amber-500/40 bg-amber-500/15 text-amber-200'
              : 'border-amber-600/40 bg-amber-100 text-amber-950'
          }`}
        >
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{clockWarning}</span>
        </div>
      )}

      {lastSyncMessage && (
        <div className="rounded-2xl border border-[#D9A66C]/30 bg-[#D9A66C]/10 px-4 py-3 text-xs">
          {lastSyncMessage}
        </div>
      )}

      {/* Per-Device Thermal Printer Configuration (daily test accessible, technical config collapsible) */}
      <div className={`rounded-3xl p-5 space-y-4 ${isNight ? 'pos-card-night' : 'pos-card-day'}`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div
              className={`mt-0.5 rounded-2xl p-2 ${
                isNight ? 'bg-[#D9A66C]/15 text-[#D9A66C]' : 'bg-[#7C4A1D]/15 text-[#7C4A1D]'
              }`}
            >
              <Printer className="h-4 w-4" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-semibold">Printer Struk Kasir (Perangkat Ini)</span>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                    isNight ? 'bg-white/10 text-[#D9A66C]' : 'bg-[#7C4A1D]/12 text-[#7C4A1D]'
                  }`}
                >
                  {printerCfg.mode === 'screen'
                    ? 'Dialog Browser'
                    : printerCfg.mode === 'network'
                      ? 'Jembatan Jaringan'
                      : 'QZ Tray'}
                </span>
                {printerCfg.mode === 'qz' && (
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                      isQzTrayAvailable()
                        ? isNight
                          ? 'bg-emerald-500/15 text-emerald-300'
                          : 'bg-emerald-100 text-emerald-900'
                        : isNight
                          ? 'bg-amber-500/15 text-amber-300'
                          : 'bg-amber-100 text-amber-950'
                    }`}
                  >
                    {isQzTrayAvailable() ? 'QZ Tray Terdeteksi' : 'QZ Tray Belum Aktif'}
                  </span>
                )}
              </div>
              <p className={`text-xs mt-0.5 ${isNight ? 'text-[#B5A391]' : 'text-[#5C4536]'}`}>
                Kasir dapat langsung menjalankan tes cetak. Setelan teknis driver disimpan di panel lanjutan.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={testingPrint}
              onClick={() => void handleTestPrint()}
              className={`min-h-[44px] rounded-full px-4 py-2 text-xs font-semibold cursor-pointer ${
                isNight ? 'bg-white/10 hover:bg-white/15' : 'bg-[#1A100A]/10 hover:bg-[#1A100A]/15'
              }`}
            >
              {testingPrint ? 'Mencetak Tes...' : 'Tes Cetak Struk'}
            </button>
            <button
              type="button"
              onClick={() => setShowPrinterAdvanced((v) => !v)}
              className={`min-h-[44px] inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-semibold cursor-pointer ${
                isNight ? 'bg-white/8 hover:bg-white/14' : 'bg-[#1A100A]/8 hover:bg-[#1A100A]/14'
              }`}
            >
              <span>Pengaturan Printer (Manajer)</span>
              <ChevronDown
                className={`h-3.5 w-3.5 transition-transform ${showPrinterAdvanced ? 'rotate-180' : ''}`}
              />
            </button>
          </div>
        </div>

        {showPrinterAdvanced && (
          <div className="space-y-4 pt-2 border-t border-current/10">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
              {(
                [
                  {
                    id: 'screen',
                    title: 'Pratinjau & Dialog Browser',
                    desc: 'Cocok untuk printer USB/Bluetooth bawaan tablet atau pratinjau layar.',
                  },
                  {
                    id: 'network',
                    title: 'Jembatan Jaringan (ESC/POS)',
                    desc: 'Kirim perintah potong kertas & laci kas langsung ke layanan cetak lokal.',
                  },
                  {
                    id: 'qz',
                    title: 'QZ Tray Desktop (ESC/POS)',
                    desc: 'Cetak instan tanpa jendela pop-up melalui aplikasi QZ Tray di komputer kasir.',
                  },
                ] as Array<{ id: PosPrinterMode; title: string; desc: string }>
              ).map((opt) => {
                const active = printerCfg.mode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setPrinterCfg((prev) => ({ ...prev, mode: opt.id }))}
                    className={`text-left rounded-2xl p-3.5 border transition cursor-pointer ${
                      active
                        ? 'border-[#D9A66C] bg-[#D9A66C]/14'
                        : isNight
                          ? 'border-white/10 bg-black/20 hover:bg-white/5'
                          : 'border-[#1A100A]/12 bg-white/70 hover:bg-white'
                    }`}
                  >
                    <div className="text-xs font-bold">{opt.title}</div>
                    <div className={`text-[11px] mt-1 leading-relaxed ${isNight ? 'text-[#B5A391]' : 'text-[#5C4536]'}`}>
                      {opt.desc}
                    </div>
                  </button>
                );
              })}
            </div>

            {printerCfg.mode === 'network' && (
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold">
                  Alamat URL Jembatan Printer
                  <input
                    type="url"
                    value={printerCfg.networkEndpoint}
                    onChange={(e) =>
                      setPrinterCfg((prev) => ({ ...prev, networkEndpoint: e.target.value }))
                    }
                    placeholder="http://127.0.0.1:9100/print"
                    className={`mt-1 w-full rounded-xl px-3.5 py-2 text-xs font-mono outline-none ${
                      isNight ? 'bg-black/35 border border-white/15' : 'bg-white border border-[#1A100A]/15'
                    }`}
                  />
                </label>
                <p className={`text-[11px] ${isNight ? 'text-[#A89684]' : 'text-[#5C4536]'}`}>
                  Pastikan layanan jembatan printer lokal aktif dan alamatnya sudah diizinkan pada pengaturan jaringan server bila memakai HTTPS.
                </p>
              </div>
            )}

            {printerCfg.mode === 'qz' && (
              <div className="space-y-2">
                <div className="flex flex-wrap items-end gap-2">
                  <label className="flex-1 min-w-[220px] block text-xs font-semibold">
                    Nama Printer di QZ Tray
                    <input
                      type="text"
                      value={printerCfg.qzPrinterName}
                      onChange={(e) =>
                        setPrinterCfg((prev) => ({ ...prev, qzPrinterName: e.target.value }))
                      }
                      placeholder="POS-Thermal atau EPSON TM-T82X"
                      className={`mt-1 w-full rounded-xl px-3.5 py-2 text-xs outline-none ${
                        isNight ? 'bg-black/35 border border-white/15' : 'bg-white border border-[#1A100A]/15'
                      }`}
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => void handleDiscoverQzPrinters()}
                    className={`min-h-[44px] rounded-full px-4 py-2 text-xs font-semibold cursor-pointer ${
                      isNight ? 'bg-white/10 hover:bg-white/15' : 'bg-[#1A100A]/10 hover:bg-[#1A100A]/15'
                    }`}
                  >
                    Cari Printer QZ
                  </button>
                </div>
                {qzPrinters.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {qzPrinters.map((pName) => (
                      <button
                        key={pName}
                        type="button"
                        onClick={() => setPrinterCfg((prev) => ({ ...prev, qzPrinterName: pName }))}
                        className={`rounded-full px-3 py-1.5 text-[11px] font-semibold cursor-pointer ${
                          printerCfg.qzPrinterName === pName
                            ? 'bg-[#D9A66C] text-[#1A100A]'
                            : isNight
                              ? 'bg-white/10 text-[#E6D9C8]'
                              : 'bg-[#1A100A]/10 text-[#2A1D15]'
                        }`}
                      >
                        {pName}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex flex-wrap items-center gap-3">
                <div className="inline-flex items-center rounded-full p-1 text-xs font-semibold bg-black/15">
                  {(
                    [
                      { id: 'outlet_default', label: 'Kertas Outlet' },
                      { id: '80mm', label: '80mm' },
                      { id: '58mm', label: '58mm' },
                    ] as const
                  ).map((w) => (
                    <button
                      key={w.id}
                      type="button"
                      onClick={() =>
                        setPrinterCfg((prev) => ({ ...prev, paperWidthOverride: w.id }))
                      }
                      className={`min-h-[36px] rounded-full px-3 py-1 cursor-pointer ${
                        printerCfg.paperWidthOverride === w.id
                          ? 'bg-[#D9A66C] text-[#1A100A] font-bold'
                          : 'opacity-80'
                      }`}
                    >
                      {w.label}
                    </button>
                  ))}
                </div>

                <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={printerCfg.openCashDrawer}
                    onChange={(e) =>
                      setPrinterCfg((prev) => ({ ...prev, openCashDrawer: e.target.checked }))
                    }
                    className="accent-[#D9A66C] h-4 w-4 rounded"
                  />
                  <span>Buka Laci Kas Otomatis (Tunai)</span>
                </label>

                <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={printerCfg.autoPrintChecker}
                    onChange={(e) =>
                      setPrinterCfg((prev) => ({ ...prev, autoPrintChecker: e.target.checked }))
                    }
                    className="accent-[#D9A66C] h-4 w-4 rounded"
                  />
                  <span>Cetak Tiket Dapur/Bar Otomatis saat Simpan Pesanan Terbuka</span>
                </label>
              </div>

              <button
                type="button"
                onClick={() => void handleSavePrinter()}
                className="min-h-[44px] rounded-full bg-[#D9A66C] px-5 py-2 text-xs font-bold text-[#1A100A] hover:brightness-105 cursor-pointer"
              >
                Simpan Printer
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Cashier-friendly device status + collapsible Manager-only activation code */}
      <div className={`rounded-3xl p-5 ${isNight ? 'pos-card-night' : 'pos-card-day'}`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div
              className={`mt-0.5 rounded-2xl p-2 ${
                deviceToken
                  ? isNight
                    ? 'bg-emerald-500/15 text-emerald-300'
                    : 'bg-emerald-100 text-emerald-800'
                  : isNight
                    ? 'bg-amber-500/15 text-amber-300'
                    : 'bg-amber-100 text-amber-800'
              }`}
            >
              <ShieldCheck className="h-4 w-4" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-semibold">Status Perangkat Kasir</span>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                    deviceToken
                      ? isNight
                        ? 'bg-emerald-500/15 text-emerald-300'
                        : 'bg-emerald-100 text-emerald-900'
                      : isNight
                        ? 'bg-amber-500/15 text-amber-300'
                        : 'bg-amber-100 text-amber-950'
                  }`}
                >
                  {deviceToken ? 'Terhubung' : 'Belum Terhubung'}
                </span>
              </div>
              <p className={`text-xs mt-0.5 ${isNight ? 'text-[#B5A391]' : 'text-[#6B5746]'}`}>
                {deviceToken
                  ? 'Perangkat ini sudah terhubung dengan server outlet. Tidak perlu diubah saat operasional harian.'
                  : 'Masukkan Kode Aktivasi Kasir dari Panel Pengelola untuk menghubungkan perangkat ini.'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setShowManagerSettings((v) => !v)}
            aria-expanded={showManagerSettings}
            className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-semibold transition cursor-pointer ${
              isNight
                ? 'bg-white/8 hover:bg-white/14 text-[#E6D9C8]'
                : 'bg-[#1A100A]/8 hover:bg-[#1A100A]/14 text-[#3A271B]'
            }`}
          >
            <KeyRound className="h-3.5 w-3.5 text-[#D9A66C]" />
            <span>Pengaturan Perangkat (Khusus Manajer)</span>
            <ChevronDown
              className={`h-3.5 w-3.5 transition-transform ${showManagerSettings ? 'rotate-180' : ''}`}
            />
          </button>
        </div>

        {showManagerSettings && (
          <div
            className={`mt-4 pt-4 border-t space-y-2.5 ${
              isNight ? 'border-white/10' : 'border-[#1A100A]/10'
            }`}
          >
            <div className="flex items-center gap-2 text-xs font-semibold text-[#D9A66C]">
              <KeyRound className="h-3.5 w-3.5" />
              <span>Kode Aktivasi Kasir</span>
            </div>
            <p className={`text-[11px] ${isNight ? 'text-[#A89684]' : 'text-[#6B5746]'}`}>
              Hanya diisi oleh Pemilik atau Manajer saat menyiapkan atau mengganti perangkat kasir
              baru. Kode dibuat melalui menu Perangkat Kasir di Panel Pengelola.
            </p>
            <div className="flex flex-wrap gap-2">
              <input
                type="password"
                value={tokenInput}
                onChange={(e) => setTokenInput(e.target.value)}
                autoComplete="off"
                placeholder="Tempel kode aktivasi kasir dari Panel Pengelola..."
                className={`flex-1 min-w-[240px] rounded-xl px-3.5 py-2 text-xs font-mono outline-none ${
                  isNight ? 'bg-black/35 border border-white/15' : 'bg-white border border-[#1A100A]/15'
                }`}
              />
              <button
                type="button"
                onClick={() => {
                  if (deviceToken) {
                    setShowSaveTokenModal(true);
                  } else {
                    onSaveDeviceToken(tokenInput.trim());
                  }
                }}
                className={`rounded-full px-4 py-2 text-xs font-semibold cursor-pointer ${
                  isNight ? 'bg-white/10 hover:bg-white/15' : 'bg-[#1A100A]/10 hover:bg-[#1A100A]/15'
                }`}
              >
                Simpan Kode
              </button>
              <button
                type="button"
                disabled={isOffline}
                title={
                  isOffline
                    ? 'Hanya dapat dilakukan saat terhubung ke internet'
                    : 'Putuskan perangkat ini & buang antrean dengan PIN Manajer'
                }
                onClick={() => setShowDiscardModal(true)}
                className="rounded-full bg-red-500/15 hover:bg-red-500/25 text-red-400 px-4 py-2 text-xs font-semibold disabled:opacity-40 cursor-pointer"
              >
                Putuskan Perangkat &amp; Buang Antrean
              </button>
            </div>
          </div>
        )}
      </div>

      <ManagerPinModal
        open={showSaveTokenModal}
        title="Otorisasi Ubah Kode Aktivasi Kasir"
        description="Mengganti atau mengosongkan Kode Aktivasi Kasir pada perangkat yang sudah terhubung memerlukan PIN Manajer atau Pemilik."
        requiredPermission="admin:devices"
        users={users}
        theme={theme}
        onApprove={() => {
          setShowSaveTokenModal(false);
          onSaveDeviceToken(tokenInput.trim());
        }}
        onCancel={() => setShowSaveTokenModal(false)}
      />

      <ManagerPinModal
        open={showDiscardModal}
        title="Putuskan Perangkat & Buang Antrean"
        description={`Aksi ini membuang ${pending.length} transaksi yang belum terkirim, memutus sambungan perangkat ini dari server, dan keluar ke layar masuk kasir. Wajib PIN Manajer atau Pemilik.`}
        requiredPermission="admin:devices"
        users={users}
        theme={theme}
        onCancel={() => setShowDiscardModal(false)}
        onApprove={(approver) => {
          setShowDiscardModal(false);
          void onForceDiscardDevice(approver);
        }}
      />

      <ManagerPinModal
        open={retryApproverTarget !== null}
        title="Otorisasi Kirim Ulang Aktivitas"
        description={
          retryApproverTarget
            ? `Aktivitas "${ACTIVITY_LABELS[retryApproverTarget.type] ?? retryApproverTarget.type}" ditolak karena memerlukan persetujuan Manajer atau Pemilik. Masukkan PIN untuk mengirim ulang.`
            : ''
        }
        requiredPermission="pos:void_paid_order"
        users={users}
        theme={theme}
        onCancel={() => setRetryApproverTarget(null)}
        onApprove={(approver) => {
          const target = retryApproverTarget;
          setRetryApproverTarget(null);
          if (target) {
            void onRetryMutation(target.mutationId, approver);
          }
        }}
      />

      {/* Outbox Table */}
      <div className={`rounded-3xl overflow-hidden ${isNight ? 'pos-card-night' : 'pos-card-day'}`}>
        <div
          className={`px-5 py-4 border-b flex flex-wrap items-center justify-between gap-2 ${
            isNight ? 'border-white/10' : 'border-[#2A1D15]/12'
          }`}
        >
          <span className="font-semibold text-sm">
            Riwayat Pengiriman Data ({outbox.length})
          </span>
          {rejected.length > 0 && (
            <button
              type="button"
              onClick={() => {
                if (!confirmClearRejected) {
                  setConfirmClearRejected(true);
                  window.setTimeout(() => setConfirmClearRejected(false), 4000);
                  return;
                }
                setConfirmClearRejected(false);
                void onClearRejected();
              }}
              className={`min-h-[44px] inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-semibold transition cursor-pointer ${
                confirmClearRejected
                  ? 'bg-rose-600 text-white'
                  : isNight
                    ? 'bg-rose-500/15 text-rose-300 hover:bg-rose-500/25'
                    : 'bg-rose-100 text-rose-800 hover:bg-rose-200'
              }`}
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>
                {confirmClearRejected
                  ? `Yakin Hapus ${rejected.length} Data Gagal?`
                  : `Bersihkan Data Gagal (${rejected.length})`}
              </span>
            </button>
          )}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="opacity-65 border-b border-white/10">
              <tr>
                <th className="px-5 py-3">No.</th>
                <th className="px-5 py-3">Aktivitas</th>
                <th className="px-5 py-3">Kasir</th>
                <th className="px-5 py-3">Waktu</th>
                <th className="px-5 py-3">Status</th>
                <th className="px-5 py-3 text-right">Tindakan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {outbox.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-5 py-8 text-center opacity-60">
                    Belum ada aktivitas yang tercatat di perangkat ini.
                  </td>
                </tr>
              ) : (
                [...outbox]
                  .sort((a, b) => b.seq - a.seq)
                  .map((m) => (
                    <tr key={m.mutationId}>
                      <td className="px-5 py-3 tabular-nums opacity-75">#{m.seq}</td>
                      <td className="px-5 py-3 font-semibold">
                        <div>{ACTIVITY_LABELS[m.type] ?? m.type}</div>
                        {m.retryOf && (
                          <div className="text-[10px] opacity-60">Pengiriman ulang</div>
                        )}
                      </td>
                      <td className="px-5 py-3">{m.actorName}</td>
                      <td className="px-5 py-3 tabular-nums opacity-75">
                        {new Date(m.occurredAt).toLocaleTimeString('id-ID')}
                      </td>
                      <td className="px-5 py-3">
                        <span
                          className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                            m.status === 'pending'
                              ? isNight
                                ? 'bg-amber-500/20 text-amber-300'
                                : 'bg-amber-100 text-amber-950'
                              : m.status === 'rejected'
                                ? isNight
                                  ? 'bg-red-500/20 text-red-300'
                                  : 'bg-red-100 text-red-900'
                                : isNight
                                  ? 'bg-emerald-500/20 text-emerald-300'
                                  : 'bg-emerald-100 text-emerald-900'
                          }`}
                        >
                          {m.status === 'pending'
                            ? 'Menunggu'
                            : m.status === 'rejected'
                              ? 'Gagal'
                              : 'Terkirim'}
                        </span>
                        {(m.errorCode || m.errorMessage) && (
                          <div
                            className={`mt-1 text-[11px] font-medium ${
                              isNight ? 'text-rose-300' : 'text-red-800'
                            }`}
                          >
                            {friendlySyncError(m.errorCode, m.errorMessage)}
                          </div>
                        )}
                      </td>
                      <td className="px-5 py-3 text-right">
                        {m.status === 'rejected' && (
                          <button
                            type="button"
                            onClick={() => {
                              if (m.errorCode === 'FORBIDDEN') {
                                setRetryApproverTarget(m);
                              } else {
                                void onRetryMutation(m.mutationId);
                              }
                            }}
                            className="min-h-[44px] inline-flex items-center gap-1 rounded-full bg-[#D9A66C] px-3.5 py-1.5 text-[11px] font-bold text-[#1A100A] cursor-pointer"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                            <span>Kirim Ulang</span>
                          </button>
                        )}
                      </td>
                    </tr>
                  ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
