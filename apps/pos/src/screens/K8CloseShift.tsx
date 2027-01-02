import { useMemo, useState } from 'react';
import { AlertTriangle, Calculator, CheckCircle2, EyeOff, Lock, ShieldCheck, Wallet } from 'lucide-react';
import { ManagerPinModal } from '../components/ManagerPinModal.js';
import type { LocalOrder, LocalShift, LocalUser } from '../lib/db.js';
import { formatRp } from '../lib/sync.js';

export interface ShiftCloseHandover {
  leftInDrawer: number;
  cashDrop: number;
}

interface K8CloseShiftProps {
  shift: LocalShift;
  activeUser: LocalUser;
  users: LocalUser[];
  shiftOwnerName?: string;
  orders: LocalOrder[];
  theme: 'night' | 'day';
  varianceNoteThreshold?: number;
  onCloseShift: (
    closingCash: number,
    closeNote: string,
    handover: ShiftCloseHandover,
    approver?: LocalUser
  ) => Promise<void>;
}

function cleanDigits(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (!digits) return '';
  return digits.replace(/^0+(?=\d)/, '');
}

function formatInputNumber(digits: string): string {
  if (!digits) return '';
  const n = Number.parseInt(digits, 10);
  return Number.isFinite(n) ? n.toLocaleString('id-ID') : '';
}

export function K8CloseShift({
  shift,
  activeUser,
  users,
  shiftOwnerName,
  orders,
  theme,
  varianceNoteThreshold = 10_000,
  onCloseShift,
}: K8CloseShiftProps) {
  const isNight = theme === 'night';
  const isCashier = activeUser.role === 'cashier';
  const ownerName = shiftOwnerName ?? shift.userName;
  const isDifferentCloser = shift.userId !== activeUser.id;
  const requiresManagerApproval = isDifferentCloser && isCashier;
  const openOrders = useMemo(() => orders.filter((o) => o.status === 'open'), [orders]);
  const openCount = openOrders.length;
  const runningTableCount = useMemo(
    () =>
      orders.filter(
        (o) => o.status !== 'void' && (o.sessions ?? []).some((s) => s.endedAt === null)
      ).length,
    [orders]
  );

  // ADR-10: attribute payments by payment.shiftId (fallback order.shiftId) & subtract cash voids in this shift
  const summary = useMemo(() => {
    let paidCount = 0;
    let voidCount = 0;
    let cashSales = 0;
    let cashVoidRefunds = 0;
    let qrisSales = 0;
    let transferSales = 0;
    let debitSales = 0;

    for (const o of orders) {
      if (o.status === 'paid') {
        let contributedToThisShift = false;
        for (const pm of o.payments) {
          if ((pm.shiftId ?? o.shiftId) !== shift.id) continue;
          contributedToThisShift = true;
          if (pm.method === 'cash') cashSales += pm.amount;
          if (pm.method === 'qris') qrisSales += pm.amount;
          if (pm.method === 'transfer') transferSales += pm.amount;
          if (pm.method === 'debit') debitSales += pm.amount;
        }
        if (contributedToThisShift) paidCount += 1;
      } else if (o.status === 'void' && (o.voidedShiftId ?? o.shiftId) === shift.id) {
        if (!(typeof o.voidReason === 'string' && o.voidReason.startsWith('Digabung ke pesanan'))) {
          voidCount += 1;
        }
        // Only subtract cashVoidRefunds for CROSS-SHIFT cash refunds (paid in an earlier shift,
        // refunded in this shift). Orders paid AND voided in this same shift are already excluded
        // from cashSales above, so subtracting them again would double-deduct the refund.
        if (o.paidAt) {
          for (const pm of o.payments) {
            if (pm.method === 'cash' && (pm.shiftId ?? o.shiftId) !== shift.id) {
              cashVoidRefunds += pm.amount;
            }
          }
        }
      }
    }

    let cashInTotal = 0;
    let cashOutTotal = 0;
    for (const mv of shift.cashMovements ?? []) {
      if (mv.type === 'in') cashInTotal += mv.amount;
      if (mv.type === 'out') cashOutTotal += mv.amount;
    }

    const expectedCash =
      shift.openingCash + cashSales - cashVoidRefunds + cashInTotal - cashOutTotal;
    return {
      paidCount,
      voidCount,
      cashSales,
      cashVoidRefunds,
      cashInTotal,
      cashOutTotal,
      qrisSales,
      transferSales,
      debitSales,
      totalSales: cashSales + qrisSales + transferSales + debitSales,
      expectedCash,
    };
  }, [orders, shift.id, shift.openingCash, shift.cashMovements]);

  const [countedText, setCountedText] = useState('');
  const [handoverMode, setHandoverMode] = useState<'drop_all' | 'keep_float'>('drop_all');
  const [leftInDrawerText, setLeftInDrawerText] = useState('0');
  const [revealed, setRevealed] = useState(!isCashier);
  const [note, setNote] = useState('');
  const [noteError, setNoteError] = useState<string | null>(null);
  const [countError, setCountError] = useState<string | null>(null);
  const [pinModalOpen, setPinModalOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const hasEnteredCash = countedText.trim().length > 0;
  const countedCash = Math.max(0, Number.parseInt(countedText || '0', 10));
  const rawLeftInDrawer =
    handoverMode === 'drop_all' ? 0 : Math.max(0, Number.parseInt(leftInDrawerText || '0', 10));
  const leftInDrawer = Math.min(countedCash, rawLeftInDrawer);
  const cashDrop = Math.max(0, countedCash - leftInDrawer);
  const variance = countedCash - summary.expectedCash;
  const isBlindLocked = isCashier && !revealed;
  const requiresNote = !isBlindLocked && hasEnteredCash && Math.abs(variance) > varianceNoteThreshold;

  const handleRevealCheck = (e?: React.MouseEvent<HTMLButtonElement>) => {
    e?.preventDefault();
    e?.stopPropagation();
    if (!hasEnteredCash) {
      setCountError('Masukkan jumlah uang tunai hasil hitung fisik di laci terlebih dahulu.');
      return;
    }
    setCountError(null);
    setRevealed(true);
  };

  const executeCloseShift = async (approver?: LocalUser) => {
    setSubmitting(true);
    try {
      const tags = [
        `Setor Brankas: ${formatRp(cashDrop)}`,
        `Ditinggal di Laci: ${formatRp(leftInDrawer)}`,
      ];
      if (summary.cashInTotal > 0) {
        tags.push(`Kas Masuk: +${formatRp(summary.cashInTotal)}`);
      }
      if (summary.cashOutTotal > 0) {
        tags.push(`Kas Keluar: -${formatRp(summary.cashOutTotal)}`);
      }
      if (approver) {
        tags.push(`Disetujui: ${approver.name}`);
      }
      const handoverSummary = `[${tags.join(' | ')}]`;
      const combinedNote = note.trim() ? `${note.trim()} ${handoverSummary}` : handoverSummary;
      await onCloseShift(countedCash, combinedNote, { leftInDrawer, cashDrop }, approver);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!hasEnteredCash) {
      setCountError('Masukkan jumlah uang tunai hasil hitung fisik di laci terlebih dahulu.');
      return;
    }
    if (isBlindLocked) {
      handleRevealCheck();
      return;
    }
    if (requiresNote && !note.trim()) {
      setNoteError(
        `Selisih kas melampaui ${formatRp(varianceNoteThreshold)}. Catatan penjelasan wajib diisi.`
      );
      return;
    }
    setCountError(null);
    setNoteError(null);
    if (requiresManagerApproval) {
      setPinModalOpen(true);
      return;
    }
    await executeCloseShift();
  };

  return (
    <div className="mx-auto max-w-4xl p-4">
      <div className="mb-5">
        <div className="inline-flex items-center gap-1.5 rounded-full bg-[#D9A66C]/15 px-3 py-1 text-xs font-semibold text-[#D9A66C]">
          <Wallet className="h-3.5 w-3.5" />
          <span>Tutup Shift &amp; Hitung Kas</span>
        </div>
        <h1 className="mt-2 font-display text-3xl font-semibold">Ringkasan Shift {ownerName}</h1>
        <p className="text-xs opacity-70 mt-1">
          Dibuka oleh {ownerName} pukul{' '}
          {new Date(shift.openedAt).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' })}
          {isDifferentCloser ? ` · Ditutup oleh ${activeUser.name}` : ''}
        </p>
      </div>

      {isDifferentCloser && (
        <div
          className={`mb-5 flex items-start gap-3 rounded-2xl border p-4 text-xs leading-relaxed ${
            isNight
              ? 'border-[#D9A66C]/40 bg-[#D9A66C]/12'
              : 'border-[#7C4A1D]/30 bg-amber-50 text-[#2A1D15]'
          }`}
        >
          <AlertTriangle
            className={`h-5 w-5 shrink-0 mt-0.5 ${isNight ? 'text-[#D9A66C]' : 'text-[#7C4A1D]'}`}
          />
          <div>
            Shift laci kas ini dibuka oleh <strong>{ownerName}</strong> dan belum ditutup saat ganti kasir.
            Anda saat ini masuk sebagai <strong>{activeUser.name}</strong>.
            {requiresManagerApproval
              ? ' Karena ini bukan shift Anda, penutupan laci kas memerlukan persetujuan PIN Manajer atau Pemilik.'
              : ' Setelah shift ini ditutup, shift baru dapat dibuka atas nama kasir yang bertugas.'}
          </div>
        </div>
      )}

      {openCount > 0 && (
        <div
          className={`mb-5 flex items-center gap-3 rounded-2xl border p-4 text-xs ${
            isNight
              ? 'border-[#D9A66C]/40 bg-[#D9A66C]/12'
              : 'border-[#7C4A1D]/30 bg-amber-50 text-[#2A1D15]'
          }`}
        >
          <AlertTriangle
            className={`h-5 w-5 shrink-0 ${isNight ? 'text-[#D9A66C]' : 'text-[#7C4A1D]'}`}
          />
          <span>
            Masih ada <strong>{openCount} pesanan terbuka</strong>
            {runningTableCount > 0 ? ` (${runningTableCount} meja biliar berjalan)` : ''}. Anda tetap
            dapat menutup shift ini dan seluruh pesanan terbuka akan diteruskan ke kasir shift
            berikutnya.
          </span>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {/* Left: Expected Summary */}
        <div className={`rounded-3xl p-6 space-y-3 text-sm ${isNight ? 'pos-card-night' : 'pos-card-day'}`}>
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-2xl font-semibold">Rekap Sistem</h2>
            {isBlindLocked && (
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                  isNight ? 'bg-[#D9A66C]/15 text-[#D9A66C]' : 'bg-[#7C4A1D]/15 text-[#7C4A1D]'
                }`}
              >
                <EyeOff className="h-3 w-3" />
                Hitung Mandiri
              </span>
            )}
          </div>

          {isBlindLocked && (
            <div
              className={`rounded-2xl border px-3.5 py-2.5 text-xs leading-relaxed ${
                isNight
                  ? 'border-[#D9A66C]/30 bg-[#D9A66C]/10'
                  : 'border-[#7C4A1D]/25 bg-amber-50/80 text-[#3B2A1E]'
              }`}
            >
              Total tunai sistem disembunyikan sementara agar kasir menghitung uang fisik di laci secara objektif terlebih dahulu.
            </div>
          )}

          <div
            className={`space-y-2 text-xs pt-2 border-t ${
              isNight ? 'border-white/10' : 'border-[#2A1D15]/12'
            }`}
          >
            <div className="flex justify-between">
              <span className="opacity-75">Transaksi Lunas / Dibatalkan</span>
              <span className="tabular-nums font-semibold">
                {summary.paidCount} lunas · {summary.voidCount} batal
              </span>
            </div>
            <div className="flex justify-between">
              <span className="opacity-75">Modal Kas Awal</span>
              <span className="tabular-nums font-semibold">{formatRp(shift.openingCash)}</span>
            </div>
            <div className="flex justify-between">
              <span className="opacity-75">Penjualan Tunai</span>
              <span className="tabular-nums font-semibold">
                {isBlindLocked ? '••••••••' : formatRp(summary.cashSales)}
              </span>
            </div>
            {summary.cashVoidRefunds > 0 && (
              <div className={`flex justify-between ${isNight ? 'text-rose-400' : 'text-rose-700'}`}>
                <span>Pengembalian Tunai (Batal Lunas)</span>
                <span className="tabular-nums font-semibold">
                  {isBlindLocked ? '••••••••' : `-${formatRp(summary.cashVoidRefunds)}`}
                </span>
              </div>
            )}
            {summary.cashInTotal > 0 && (
              <div
                className={`flex justify-between ${isNight ? 'text-emerald-400' : 'text-emerald-800'}`}
              >
                <span>Kas Masuk Tengah Shift</span>
                <span className="tabular-nums font-semibold">
                  {isBlindLocked ? '••••••••' : `+${formatRp(summary.cashInTotal)}`}
                </span>
              </div>
            )}
            {summary.cashOutTotal > 0 && (
              <div className={`flex justify-between ${isNight ? 'text-rose-400' : 'text-rose-700'}`}>
                <span>Kas Keluar Tengah Shift</span>
                <span className="tabular-nums font-semibold">
                  {isBlindLocked ? '••••••••' : `-${formatRp(summary.cashOutTotal)}`}
                </span>
              </div>
            )}
            <div className="flex justify-between">
              <span className="opacity-75">QRIS</span>
              <span className="tabular-nums">{formatRp(summary.qrisSales)}</span>
            </div>
            <div className="flex justify-between">
              <span className="opacity-75">Transfer</span>
              <span className="tabular-nums">{formatRp(summary.transferSales)}</span>
            </div>
            <div className="flex justify-between">
              <span className="opacity-75">Kartu Debit</span>
              <span className="tabular-nums">{formatRp(summary.debitSales)}</span>
            </div>
          </div>

          <div
            className={`border-t pt-3 flex justify-between items-center text-base font-bold ${
              isNight ? 'border-white/10' : 'border-[#2A1D15]/12'
            }`}
          >
            <span>Kas Seharusnya di Laci</span>
            {isBlindLocked ? (
              <span
                className={`inline-flex items-center gap-1.5 text-xs font-semibold ${
                  isNight ? 'text-[#D9A66C]' : 'text-[#7C4A1D]'
                }`}
              >
                <Lock className="h-3.5 w-3.5" />
                Tampil setelah hitung fisik
              </span>
            ) : (
              <span className={`tabular-nums ${isNight ? 'text-[#D9A66C]' : 'text-[#7C4A1D]'}`}>
                {formatRp(summary.expectedCash)}
              </span>
            )}
          </div>
        </div>

        {/* Right: Counted Cash Form */}
        <form
          onSubmit={handleSubmit}
          className={`rounded-3xl p-6 flex flex-col justify-between ${isNight ? 'pos-card-night' : 'pos-card-day'}`}
        >
          <div>
            <h2 className="font-display text-2xl font-semibold">Hitung Kas Fisik</h2>
            <p className="mt-1 text-xs opacity-70">
              Hitung seluruh uang tunai di laci, lalu masukkan jumlah totalnya di bawah ini.
            </p>
            <div className="mt-4">
              <label
                htmlFor="counted-cash-input"
                className="block text-xs font-semibold uppercase tracking-wider opacity-70 mb-1.5"
              >
                Uang Tunai di Laci
              </label>
              <div
                className={`flex items-center rounded-2xl px-4 py-3 transition ${
                  isNight
                    ? 'bg-black/35 border border-white/15 focus-within:border-[#D9A66C]'
                    : 'bg-white border border-[#1A100A]/15 focus-within:border-[#1A100A]'
                }`}
              >
                <span className="text-base font-semibold opacity-60 mr-2 select-none">Rp</span>
                <input
                  id="counted-cash-input"
                  type="text"
                  inputMode="numeric"
                  placeholder="0"
                  value={formatInputNumber(countedText)}
                  onChange={(e) => {
                    setCountedText(cleanDigits(e.target.value));
                    if (countError) setCountError(null);
                  }}
                  className={`w-full bg-transparent text-xl font-bold tabular-nums outline-none ${
                    isNight
                      ? 'text-[#F5EFE6] placeholder:text-white/25'
                      : 'text-[#1A100A] placeholder:text-[#1A100A]/30'
                  }`}
                />
              </div>
              {countError && (
                <p
                  className={`mt-1.5 text-xs font-semibold ${
                    isNight ? 'text-rose-300' : 'text-rose-700'
                  }`}
                  role="alert"
                >
                  {countError}
                </p>
              )}
            </div>

            <div
              className={`mt-3 flex items-center justify-between rounded-2xl px-4 py-2.5 text-xs ${
                isNight ? 'bg-black/20' : 'bg-[#2A1D15]/8'
              }`}
            >
              <span className="opacity-80">Selisih Kas</span>
              {isBlindLocked ? (
                <span className="font-medium opacity-75">Menunggu pemeriksaan</span>
              ) : !hasEnteredCash ? (
                <span className="font-medium opacity-75">Belum diisi</span>
              ) : (
                <span
                  className={`font-bold tabular-nums ${
                    variance === 0
                      ? isNight
                        ? 'text-emerald-400'
                        : 'text-emerald-800'
                      : variance > 0
                        ? isNight
                          ? 'text-sky-400'
                          : 'text-sky-800'
                        : isNight
                          ? 'text-red-400'
                          : 'text-rose-700'
                  }`}
                >
                  {variance === 0 ? 'Cocok (Rp 0)' : `${variance > 0 ? '+' : ''}${formatRp(variance)}`}
                </span>
              )}
            </div>

            {!isBlindLocked && hasEnteredCash && countedCash > 0 && (
              <div className="mt-4 space-y-2.5">
                <div className="text-xs font-semibold uppercase tracking-wider opacity-70">
                  Penyerahan Uang Laci
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setHandoverMode('drop_all');
                      setLeftInDrawerText('0');
                    }}
                    className={`rounded-2xl px-3 py-2.5 text-xs font-semibold border transition cursor-pointer ${
                      handoverMode === 'drop_all'
                        ? 'bg-[#D9A66C] border-[#D9A66C] text-[#1A100A]'
                        : isNight
                          ? 'bg-black/25 border-white/12 text-[#E5D7C6] hover:bg-white/8'
                          : 'bg-white/70 border-[#1A100A]/12 text-[#1A100A] hover:bg-black/5'
                    }`}
                  >
                    Setor Semua
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setHandoverMode('keep_float');
                      if (leftInDrawerText === '0') {
                        const suggested = Math.min(countedCash, 200_000);
                        setLeftInDrawerText(String(suggested));
                      }
                    }}
                    className={`rounded-2xl px-3 py-2.5 text-xs font-semibold border transition cursor-pointer ${
                      handoverMode === 'keep_float'
                        ? 'bg-[#D9A66C] border-[#D9A66C] text-[#1A100A]'
                        : isNight
                          ? 'bg-black/25 border-white/12 text-[#E5D7C6] hover:bg-white/8'
                          : 'bg-white/70 border-[#1A100A]/12 text-[#1A100A] hover:bg-black/5'
                    }`}
                  >
                    Sisakan Modal Laci
                  </button>
                </div>

                {handoverMode === 'keep_float' && (
                  <div
                    className={`rounded-2xl border p-3.5 space-y-2.5 ${
                      isNight ? 'border-white/10 bg-black/20' : 'border-[#1A100A]/10 bg-black/5'
                    }`}
                  >
                    <div
                      className={`flex items-center rounded-xl px-3 py-2 ${
                        isNight
                          ? 'bg-black/35 border border-white/15 focus-within:border-[#D9A66C]'
                          : 'bg-white border border-[#1A100A]/15 focus-within:border-[#1A100A]'
                      }`}
                    >
                      <span className="text-xs font-semibold opacity-60 mr-2 select-none">Rp</span>
                      <input
                        id="left-in-drawer-input"
                        type="text"
                        inputMode="numeric"
                        placeholder="0"
                        value={formatInputNumber(leftInDrawerText)}
                        onChange={(e) => setLeftInDrawerText(cleanDigits(e.target.value))}
                        className={`w-full bg-transparent text-sm font-bold tabular-nums outline-none ${
                          isNight ? 'text-[#F5EFE6]' : 'text-[#1A100A]'
                        }`}
                      />
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {[
                        { label: '200rb', value: 200_000 },
                        { label: '300rb', value: 300_000 },
                        { label: '500rb', value: 500_000 },
                        { label: 'Semua', value: countedCash },
                      ]
                        .filter((opt) => opt.value <= countedCash)
                        .map((opt) => (
                          <button
                            key={opt.label}
                            type="button"
                            onClick={() => setLeftInDrawerText(String(opt.value))}
                            className={`rounded-full px-2.5 py-1 text-[11px] font-semibold tabular-nums transition cursor-pointer ${
                              leftInDrawer === opt.value
                                ? 'bg-[#D9A66C] text-[#1A100A]'
                                : isNight
                                  ? 'bg-white/8 hover:bg-white/15 text-[#E5D7C6]'
                                  : 'bg-[#1A100A]/8 hover:bg-[#1A100A]/15 text-[#1A100A]'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                    </div>
                    <div className="pt-1.5 border-t border-white/10 flex items-center justify-between text-xs">
                      <span className="opacity-75">Disetor ke Brankas</span>
                      <span className="font-bold tabular-nums text-[#D9A66C]">{formatRp(cashDrop)}</span>
                    </div>
                  </div>
                )}
              </div>
            )}

            <div className="mt-4">
              <label
                className={`block text-xs font-semibold uppercase tracking-wider mb-1.5 ${
                  requiresNote ? 'text-rose-400' : 'opacity-70'
                }`}
              >
                {requiresNote
                  ? `Alasan Selisih Kas (Wajib, > ${formatRp(varianceNoteThreshold)})`
                  : 'Catatan Tambahan (Opsional)'}
              </label>
              {requiresNote ? (
                <textarea
                  rows={2}
                  required
                  value={note}
                  onChange={(e) => {
                    setNote(e.target.value);
                    if (noteError) setNoteError(null);
                  }}
                  placeholder="Jelaskan penyebab selisih uang di laci..."
                  className={`w-full rounded-2xl px-3.5 py-2.5 text-xs outline-none border ${
                    isNight
                      ? 'bg-black/35 border-rose-400/50 text-[#F5EFE6]'
                      : 'bg-white border-rose-500/50 text-[#1A100A]'
                  }`}
                />
              ) : (
                <input
                  type="text"
                  value={note}
                  onChange={(e) => {
                    setNote(e.target.value);
                    if (noteError) setNoteError(null);
                  }}
                  placeholder="Tulis catatan bila perlu..."
                  className={`w-full rounded-2xl px-3.5 py-2.5 text-xs outline-none ${
                    isNight
                      ? 'bg-black/35 border border-white/15 text-[#F5EFE6]'
                      : 'bg-white border border-[#1A100A]/15 text-[#1A100A]'
                  }`}
                />
              )}
              {noteError && (
                <p className="mt-1.5 text-xs font-semibold text-rose-400" role="alert">
                  {noteError}
                </p>
              )}
            </div>
          </div>

          {isBlindLocked ? (
            <button
              key="btn-reveal-check"
              type="button"
              onClick={handleRevealCheck}
              disabled={!hasEnteredCash}
              className="mt-6 w-full inline-flex items-center justify-center gap-2 rounded-full bg-[#D9A66C] py-3.5 text-sm font-bold text-[#1A100A] shadow-lg transition hover:brightness-105 disabled:opacity-40 cursor-pointer"
            >
              <Calculator className="h-4 w-4" />
              <span>Periksa &amp; Cocokkan Kas</span>
            </button>
          ) : (
            <button
              key="btn-confirm-close"
              type="submit"
              disabled={submitting || !hasEnteredCash}
              className="mt-6 w-full inline-flex items-center justify-center gap-2 rounded-full bg-[#D9A66C] py-3.5 text-sm font-bold text-[#1A100A] shadow-lg transition hover:brightness-105 disabled:opacity-40 cursor-pointer"
            >
              {requiresManagerApproval ? (
                <ShieldCheck className="h-4 w-4" />
              ) : (
                <CheckCircle2 className="h-4 w-4" />
              )}
              <span>
                {submitting
                  ? 'Menutup Shift...'
                  : requiresManagerApproval
                    ? 'Minta PIN Manajer & Tutup Shift'
                    : 'Konfirmasi & Tutup Shift'}
              </span>
            </button>
          )}
        </form>
      </div>

      <ManagerPinModal
        open={pinModalOpen}
        title="Otorisasi Tutup Shift Kasir Lain"
        description={`Shift ini dibuka oleh ${ownerName}. Masukkan PIN Manajer/Pemilik untuk menyetujui penutupan oleh ${activeUser.name}.`}
        requiredPermission="admin:dashboard"
        users={users}
        theme={theme}
        onApprove={(approver) => {
          setPinModalOpen(false);
          void executeCloseShift(approver);
        }}
        onCancel={() => setPinModalOpen(false)}
      />
    </div>
  );
}
