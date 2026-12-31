import { useCallback, useEffect, useMemo, useState } from 'react';
import { Copy, MonitorSmartphone, Plus, RefreshCw, ShieldOff } from 'lucide-react';
import { renderQrDataUri } from '@coffee-and-cue/shared';
import { api, type ApiDeviceRow } from '../lib/api.js';
import { FeedbackBanner } from '../components/FeedbackBanner.js';
import { useRealtimeRefresh } from '../lib/useRealtimeEvents.js';

interface A13DevicesProps {
  onOpenActivityLogs?: () => void;
}

function getDeviceConnectionStatus(d: ApiDeviceRow): { label: string; cls: string } {
  if (d.revokedAt) {
    return { label: 'Dicabut', cls: 'bg-rose-500/15 text-rose-700' };
  }
  if (!d.lastSeenAt) {
    return { label: 'Belum Terhubung', cls: 'bg-[#2a1d15]/10 text-[#5e4d41]' };
  }
  const ageMs = Date.now() - new Date(d.lastSeenAt).getTime();
  if (ageMs <= 10 * 60 * 1000) {
    return { label: 'Online', cls: 'bg-[#163B28]/14 text-[#163B28]' };
  }
  return { label: 'Offline / Siaga', cls: 'bg-amber-500/16 text-amber-900' };
}

export function A13Devices({ onOpenActivityLogs }: A13DevicesProps) {
  const [devices, setDevices] = useState<ApiDeviceRow[]>([]);
  const [name, setName] = useState('');
  const [issuedToken, setIssuedToken] = useState<string | null>(null);
  const [copyStatus, setCopyStatus] = useState<'idle' | 'copied' | 'failed'>('idle');
  const [loading, setLoading] = useState(false);
  const [registering, setRegistering] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [confirmRevokeId, setConfirmRevokeId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setError(null);
      const res = await api.getDevices();
      setDevices(res.devices);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat daftar perangkat');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useRealtimeRefresh(['sync.status', 'master.changed'], load, true);

  const pairingQrDataUri = useMemo(() => {
    if (!issuedToken) return null;
    try {
      return renderQrDataUri(issuedToken);
    } catch {
      return null;
    }
  }, [issuedToken]);

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || registering) return;
    setRegistering(true);
    try {
      setError(null);
      setNotice(null);
      const targetName = name.trim();
      const res = await api.registerDevice(targetName);
      setIssuedToken(res.deviceToken);
      setCopyStatus('idle');
      setName('');
      setNotice(`Perangkat "${targetName}" berhasil didaftarkan. Pindai QR atau salin kodenya sekarang.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mendaftarkan perangkat baru');
    } finally {
      setRegistering(false);
    }
  };

  const handleRevoke = async (id: string) => {
    if (revokingId) return;
    if (confirmRevokeId !== id) {
      setConfirmRevokeId(id);
      window.setTimeout(() => {
        setConfirmRevokeId((curr) => (curr === id ? null : curr));
      }, 4000);
      return;
    }
    setConfirmRevokeId(null);
    setRevokingId(id);
    try {
      setError(null);
      setNotice(null);
      await api.revokeDevice(id);
      setNotice('Akses perangkat berhasil dicabut.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mencabut perangkat');
    } finally {
      setRevokingId(null);
    }
  };

  const handleCopy = async () => {
    if (!issuedToken) return;
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(issuedToken);
        setCopyStatus('copied');
      } else {
        const ta = document.createElement('textarea');
        ta.value = issuedToken;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand('copy');
        ta.remove();
        setCopyStatus(ok ? 'copied' : 'failed');
      }
    } catch {
      setCopyStatus('failed');
    }
    window.setTimeout(() => setCopyStatus('idle'), 2400);
  };

  return (
    <div className="space-y-4">
      <section className="admin-hero p-5 sm:px-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="text-[11px] uppercase tracking-[0.14em] text-[#e3bd8f]/85 font-semibold">
            Perangkat Kasir POS
          </div>
          <h1 className="mt-1 text-[clamp(22px,2.2vw,28px)] font-medium text-[#fbf1e6]">
            Hubungkan &amp; kelola{' '}
            <em className="font-display italic font-normal text-[#f0cfa6] text-[1.18em]">
              perangkat
            </em>{' '}
            kasir
          </h1>
          <p className="mt-1 text-xs text-[#faecdc]/70">
            Daftarkan tablet atau komputer kasir baru untuk mendapatkan QR / Kode Aktivasi Kasir
            yang dipindai atau dimasukkan di aplikasi Kasir.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          className="min-h-[40px] px-4 rounded-full text-xs font-semibold text-[#faecdc] border border-white/15 hover:bg-white/10 inline-flex items-center gap-1.5 self-start sm:self-center cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Muat Ulang</span>
        </button>
      </section>

      {error && <FeedbackBanner tone="error" message={error} onDismiss={() => setError(null)} />}
      {notice && (
        <FeedbackBanner tone="success" message={notice} onDismiss={() => setNotice(null)} />
      )}

      {issuedToken && (
        <div className="rounded-2xl bg-[#3a2619] text-[#fbf1e6] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex flex-col sm:flex-row sm:items-center gap-4 min-w-0">
            {pairingQrDataUri && (
              <div className="bg-white p-2 rounded-xl shrink-0 self-start">
                <img
                  src={pairingQrDataUri}
                  alt="QR Kode Aktivasi Perangkat Kasir"
                  className="w-28 h-28 object-contain"
                />
              </div>
            )}
            <div className="min-w-0 space-y-1.5">
              <div className="text-xs font-semibold text-[#f0cfa6]">
                Kode Aktivasi Kasir Baru (hanya tampil satu kali):
              </div>
              <code className="block text-xs font-mono break-all bg-black/25 rounded-xl px-3 py-2 select-all">
                {issuedToken}
              </code>
              {copyStatus === 'failed' && (
                <div className="text-[11px] text-amber-300">
                  Browser memblokir salin otomatis di koneksi lokal HTTP. Klik teks kode di atas
                  lalu tekan Ctrl+C, atau pindai QR di samping.
                </div>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={() => void handleCopy()}
            className="min-h-[40px] rounded-full bg-[#D9A66C] text-[#1A100A] px-4 py-1.5 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0 self-start sm:self-center"
          >
            <Copy className="w-3.5 h-3.5" />
            <span>
              {copyStatus === 'copied'
                ? 'Tersalin!'
                : copyStatus === 'failed'
                  ? 'Pilih & Salin Manual'
                  : 'Salin Kode'}
            </span>
          </button>
        </div>
      )}

      <form onSubmit={handleRegister} className="admin-card p-5 flex flex-wrap gap-2.5">
        <input
          type="text"
          required
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Nama perangkat baru (contoh: Tablet Kasir Bar 2)"
          className="flex-1 min-w-[240px] rounded-full bg-white border border-[#2a1d15]/15 px-4 py-2 text-xs"
        />
        <button
          type="submit"
          disabled={registering}
          className="min-h-[40px] rounded-full text-xs font-bold text-[#3b1a08] px-5 py-2 inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
          style={{ background: 'linear-gradient(180deg, #e0a96d, #c9864a)' }}
        >
          <Plus className="w-4 h-4" />
          <span>{registering ? 'Mendaftarkan...' : 'Daftarkan Perangkat'}</span>
        </button>
      </form>

      <div className="admin-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#2a1d15]/10 text-[#5e4d41]">
              <tr>
                <th className="px-5 py-3.5">Perangkat</th>
                <th className="px-5 py-3.5">Status Koneksi</th>
                <th className="px-5 py-3.5">Terakhir Aktif</th>
                <th className="px-5 py-3.5 text-right">Antrean Sinkron</th>
                <th className="px-5 py-3.5 text-right">Gagal 24 Jam</th>
                <th className="px-5 py-3.5 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#2a1d15]/8">
              {devices.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-5 py-8 text-center text-[#5e4d41]">
                    {loading ? 'Memuat daftar perangkat...' : 'Belum ada perangkat kasir terdaftar.'}
                  </td>
                </tr>
              ) : (
                devices.map((d) => {
                  const conn = getDeviceConnectionStatus(d);
                  const failedCount = d.rejected24h ?? 0;
                  return (
                    <tr key={d.id}>
                      <td className="px-5 py-3.5 font-semibold text-[#2a1d15] flex items-center gap-2">
                        <MonitorSmartphone className="w-4 h-4 text-[#a0673f]" />
                        <span>{d.name}</span>
                      </td>
                      <td className="px-5 py-3.5">
                        <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${conn.cls}`}>
                          {conn.label}
                        </span>
                      </td>
                      <td className="px-5 py-3.5 text-[#594336] tabular-nums">
                        {d.lastSeenAt
                          ? new Date(d.lastSeenAt).toLocaleString('id-ID', {
                              dateStyle: 'short',
                              timeStyle: 'short',
                            })
                          : 'Belum pernah'}
                      </td>
                      <td className="px-5 py-3.5 text-right font-semibold tabular-nums">
                        <span className={d.pendingCount > 0 ? 'text-amber-700' : 'text-[#5e4d41]'}>
                          {d.pendingCount}
                        </span>
                      </td>
                      <td className="px-5 py-3.5 text-right font-semibold tabular-nums">
                        {failedCount > 0 && onOpenActivityLogs ? (
                          <button
                            type="button"
                            onClick={onOpenActivityLogs}
                            title="Lihat detail di Log Aktivitas"
                            className="rounded-full bg-rose-600/12 text-rose-800 hover:bg-rose-600/20 px-2.5 py-0.5 font-bold underline decoration-dotted cursor-pointer"
                          >
                            {failedCount} (Lihat Log)
                          </button>
                        ) : (
                          <span className={failedCount > 0 ? 'text-rose-700' : 'text-[#5e4d41]'}>
                            {failedCount}
                          </span>
                        )}
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        {!d.revokedAt && (
                          <button
                            type="button"
                            disabled={revokingId === d.id}
                            onClick={() => void handleRevoke(d.id)}
                            className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-[11px] font-semibold transition disabled:opacity-50 cursor-pointer ${
                              confirmRevokeId === d.id
                                ? 'bg-rose-600 text-white font-bold shadow-sm'
                                : 'bg-rose-500/12 text-rose-700 hover:bg-rose-500/20'
                            }`}
                          >
                            <ShieldOff className="w-3 h-3" />
                            <span>
                              {revokingId === d.id
                                ? 'Mencabut...'
                                : confirmRevokeId === d.id
                                  ? 'Yakin Cabut?'
                                  : 'Cabut Akses'}
                            </span>
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
