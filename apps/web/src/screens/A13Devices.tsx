import { useEffect, useState } from 'react';
import { Copy, MonitorSmartphone, Plus, ShieldOff } from 'lucide-react';
import { api, type ApiDeviceRow } from '../lib/api.js';

export function A13Devices() {
  const [devices, setDevices] = useState<ApiDeviceRow[]>([]);
  const [name, setName] = useState('');
  const [issuedToken, setIssuedToken] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [confirmRevokeId, setConfirmRevokeId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    try {
      setError(null);
      const res = await api.getDevices();
      setDevices(res.devices);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat daftar perangkat');
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    try {
      setError(null);
      const res = await api.registerDevice(name.trim());
      setIssuedToken(res.deviceToken);
      setName('');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mendaftarkan perangkat baru');
    }
  };

  const handleRevoke = async (id: string) => {
    if (confirmRevokeId !== id) {
      setConfirmRevokeId(id);
      window.setTimeout(() => {
        setConfirmRevokeId((curr) => (curr === id ? null : curr));
      }, 4000);
      return;
    }
    setConfirmRevokeId(null);
    try {
      setError(null);
      await api.revokeDevice(id);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mencabut perangkat');
    }
  };

  const handleCopy = async () => {
    if (!issuedToken) return;
    await navigator.clipboard.writeText(issuedToken).catch(() => {});
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="space-y-4">
      <section className="admin-hero p-5 sm:px-6">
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
        <p className="mt-1 text-xs text-[#faecdc]/65">
          Daftarkan tablet atau komputer kasir baru untuk mendapatkan Kode Aktivasi Kasir yang
          dimasukkan pada layar masuk atau Pengaturan Perangkat di aplikasi Kasir.
        </p>
      </section>

      {error && (
        <div className="rounded-2xl bg-rose-600/15 border border-rose-600/30 px-4 py-2.5 text-xs font-semibold text-rose-800">
          {error}
        </div>
      )}

      {issuedToken && (
        <div className="rounded-2xl bg-[#3a2619] text-[#fbf1e6] p-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-xs font-semibold text-[#f0cfa6]">
              Kode Aktivasi Kasir Baru (hanya tampil satu kali):
            </div>
            <code className="text-xs font-mono break-all">{issuedToken}</code>
          </div>
          <button
            type="button"
            onClick={handleCopy}
            className="rounded-full bg-[#D9A66C] text-[#1A100A] px-4 py-1.5 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Copy className="w-3.5 h-3.5" />
            <span>{copied ? 'Tersalin!' : 'Salin Kode'}</span>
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
          className="flex-1 min-w-[240px] rounded-full bg-white border border-[#2a1d15]/15 px-4 py-2 text-xs outline-none"
        />
        <button
          type="submit"
          className="rounded-full text-xs font-bold text-[#3b1a08] px-5 py-2 inline-flex items-center gap-1.5 cursor-pointer"
          style={{ background: 'linear-gradient(180deg, #e0a96d, #c9864a)' }}
        >
          <Plus className="w-4 h-4" />
          <span>Daftarkan Perangkat</span>
        </button>
      </form>

      <div className="admin-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#2a1d15]/10 text-[#8a786b]">
              <tr>
                <th className="px-5 py-3.5">Perangkat</th>
                <th className="px-5 py-3.5">Urutan Sinkron</th>
                <th className="px-5 py-3.5">Terakhir Terlihat</th>
                <th className="px-5 py-3.5 text-right">Tertunda</th>
                <th className="px-5 py-3.5 text-right">Aktivitas Gagal 24j</th>
                <th className="px-5 py-3.5">Status</th>
                <th className="px-5 py-3.5 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#2a1d15]/8">
              {devices.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-5 py-8 text-center text-[#8a786b]">
                    Belum ada perangkat kasir terdaftar.
                  </td>
                </tr>
              ) : (
                devices.map((d) => (
                  <tr key={d.id}>
                    <td className="px-5 py-3.5 font-semibold text-[#2a1d15] flex items-center gap-2">
                      <MonitorSmartphone className="w-4 h-4 text-[#a0673f]" />
                      <span>{d.name}</span>
                    </td>
                    <td className="px-5 py-3.5 font-mono tabular-nums">#{d.lastSeq}</td>
                    <td className="px-5 py-3.5 text-[#594336] tabular-nums">
                      {d.lastSeenAt
                        ? new Date(d.lastSeenAt).toLocaleString('id-ID', {
                            dateStyle: 'short',
                            timeStyle: 'short',
                          })
                        : 'Belum pernah'}
                    </td>
                    <td className="px-5 py-3.5 text-right font-semibold tabular-nums">
                      <span
                        className={d.pendingCount > 0 ? 'text-amber-700' : 'text-[#8a786b]'}
                      >
                        {d.pendingCount}
                      </span>
                    </td>
                    <td className="px-5 py-3.5 text-right font-semibold tabular-nums">
                      <span
                        className={(d.rejected24h ?? 0) > 0 ? 'text-rose-700' : 'text-[#8a786b]'}
                      >
                        {d.rejected24h ?? 0}
                      </span>
                    </td>
                    <td className="px-5 py-3.5">
                      {d.revokedAt ? (
                        <span className="rounded-full bg-rose-500/15 text-rose-700 px-2.5 py-0.5 text-[11px] font-semibold">
                          Dicabut
                        </span>
                      ) : (
                        <span className="rounded-full bg-[#163B28]/14 text-[#163B28] px-2.5 py-0.5 text-[11px] font-semibold">
                          Aktif
                        </span>
                      )}
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      {!d.revokedAt && (
                        <button
                          type="button"
                          onClick={() => handleRevoke(d.id)}
                          className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-[11px] font-semibold transition cursor-pointer ${
                            confirmRevokeId === d.id
                              ? 'bg-rose-600 text-white font-bold shadow-sm'
                              : 'bg-rose-500/12 text-rose-700 hover:bg-rose-500/20'
                          }`}
                        >
                          <ShieldOff className="w-3 h-3" />
                          <span>{confirmRevokeId === d.id ? 'Yakin Cabut?' : 'Cabut Akses'}</span>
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
