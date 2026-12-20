import { useCallback, useEffect, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowRightLeft,
  CheckCircle2,
  Clock,
  Play,
  Radio,
  RefreshCw,
  Square,
} from 'lucide-react';
import { BilliardTableTopDown } from '../components/BilliardTableTopDown.js';
import { formatRp } from '../lib/sync.js';

export interface LiveTableRow {
  id: string;
  code: string;
  type: 'regular' | 'vip';
  active: boolean;
  status: 'available' | 'occupied';
  activeSession: {
    id: string;
    orderId: string;
    startedAt: string;
    liveCharge: {
      actualMinutes: number;
      billedMinutes: number;
      totalAmount: number;
      rows: Array<{ planName: string; minutes: number; amount: number }>;
    } | null;
  } | null;
}

interface K4TableMapProps {
  theme: 'night' | 'day';
  onRunningCountChange?: (count: number) => void;
}

function formatDuration(startedAtIso: string, nowMs: number): string {
  const diffSec = Math.max(0, Math.floor((nowMs - new Date(startedAtIso).getTime()) / 1000));
  const h = Math.floor(diffSec / 3600);
  const m = Math.floor((diffSec % 3600) / 60);
  const s = diffSec % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function K4TableMap({ theme, onRunningCountChange }: K4TableMapProps) {
  const isDark = theme === 'night';
  const [tables, setTables] = useState<LiveTableRow[]>([]);
  const [selectedId, setSelectedId] = useState<string>('');
  const [moveTargetId, setMoveTargetId] = useState<string>('');
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [sseConnected, setSseConnected] = useState(false);
  const [busyAction, setBusyAction] = useState(false);
  const [confirmEndId, setConfirmEndId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const fetchTables = useCallback(async () => {
    try {
      const res = await fetch('/api/v1/tables/live');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as { tables: LiveTableRow[] };
      setTables(data.tables);
      const running = data.tables.filter((t) => t.status === 'occupied').length;
      onRunningCountChange?.(running);
      setSelectedId((prev) => prev || data.tables[0]?.id || '');
      setError(null);
    } catch {
      setError('Server API belum terjangkau untuk status meja live.');
    }
  }, [onRunningCountChange]);

  useEffect(() => {
    void fetchTables();
    const tick = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(tick);
  }, [fetchTables]);

  // Realtime SSE subscription (/api/v1/events) for 2-screen instant sync
  useEffect(() => {
    const es = new EventSource('/api/v1/events');
    es.addEventListener('connected', () => setSseConnected(true));
    es.addEventListener('table.updated', () => void fetchTables());
    es.addEventListener('master.changed', () => void fetchTables());
    es.onerror = () => setSseConnected(false);
    return () => {
      es.close();
      setSseConnected(false);
    };
  }, [fetchTables]);

  const selected = tables.find((t) => t.id === selectedId) ?? tables[0];
  const availableTargets = tables.filter(
    (t) => t.status === 'available' && t.id !== selected?.id && t.active
  );

  const handleStart = async (table: LiveTableRow) => {
    setBusyAction(true);
    setNotice(null);
    try {
      const res = await fetch(`/api/v1/tables/${table.id}/start`, { method: 'POST' });
      if (!res.ok) {
        const err = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
        throw new Error(err?.error?.message ?? 'Gagal memulai sesi meja');
      }
      setNotice(`Sesi meja ${table.code} dimulai & disiarkan realtime.`);
      await fetchTables();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memulai sesi');
    } finally {
      setBusyAction(false);
    }
  };

  const handleMove = async (fromTable: LiveTableRow) => {
    const targetId = moveTargetId || availableTargets[0]?.id;
    if (!targetId) return;
    setBusyAction(true);
    setNotice(null);
    try {
      const res = await fetch(`/api/v1/tables/${fromTable.id}/move`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ toTableId: targetId }),
      });
      if (!res.ok) throw new Error('Gagal memindahkan meja');
      const targetTable = tables.find((t) => t.id === targetId);
      setSelectedId(targetId);
      setMoveTargetId('');
      setNotice(`Sesi dipindahkan dari ${fromTable.code} ke ${targetTable?.code ?? 'meja baru'}.`);
      await fetchTables();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal pindah meja');
    } finally {
      setBusyAction(false);
    }
  };

  const handleEnd = async (table: LiveTableRow) => {
    if (confirmEndId !== table.id) {
      setConfirmEndId(table.id);
      window.setTimeout(() => {
        setConfirmEndId((curr) => (curr === table.id ? null : curr));
      }, 4000);
      return;
    }
    setConfirmEndId(null);
    setBusyAction(true);
    setNotice(null);
    try {
      const res = await fetch(`/api/v1/tables/${table.id}/end`, { method: 'POST' });
      if (!res.ok) throw new Error('Gagal mengakhiri sesi');
      const body = (await res.json()) as { amount: number; billedMinutes: number; orderTotal: number };
      setNotice(
        `Sesi ${table.code} selesai (${body.billedMinutes} mnt · Sewa ${formatRp(body.amount)} · Total + PBJT ${formatRp(body.orderTotal)}).`
      );
      await fetchTables();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengakhiri sesi');
    } finally {
      setBusyAction(false);
    }
  };

  const cardCls = isDark ? 'glass-dark text-ink-primary' : 'pos-day-card text-ink-parchment';
  const subCls = isDark
    ? 'glass-dark-subtle border border-border-subtle text-ink-primary'
    : 'pos-day-sub text-ink-parchment';
  const subtleText = isDark ? 'text-ink-muted' : 'text-ink-parchment-muted';
  const accentText = isDark ? 'text-caramel-400' : 'text-caramel-700';

  const runningCount = tables.filter((t) => t.status === 'occupied').length;

  return (
    <div className="max-w-[1440px] mx-auto px-3 sm:px-6 py-4 sm:py-5 space-y-4">
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-semibold leading-none">
            K4 · Denah Meja Biliar 9-Feet
          </h1>
          <p className={`text-xs mt-1 ${subtleText}`}>
            {runningCount} dari {tables.length} meja sedang bermain · Pembaruan otomatis lintas layar.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold border ${
              sseConnected
                ? 'bg-felt-600/25 border-felt-400/40 text-felt-400'
                : 'bg-amber-500/15 border-amber-400/40 text-amber-300'
            }`}
          >
            <Radio className={`w-3.5 h-3.5 ${sseConnected ? 'animate-pulse' : ''}`} />
            <span>{sseConnected ? 'Realtime Aktif' : 'Menghubungkan...'}</span>
          </span>

          <button
            type="button"
            onClick={() => void fetchTables()}
            className={`min-h-[38px] px-3.5 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${subCls}`}
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Segarkan</span>
          </button>
        </div>
      </div>

      {notice && (
        <div className="rounded-2xl bg-[#163B28] text-[#F5ECE2] px-4 py-2.5 text-xs font-semibold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-[#5EB585] shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {error && (
        <div className="rounded-2xl bg-rose-600/15 border border-rose-500/35 px-4 py-2.5 text-xs font-semibold text-rose-300">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left: 9-Feet Overhead Billiard Table Grid */}
        <section className="lg:col-span-8 min-w-0 grid grid-cols-1 sm:grid-cols-2 gap-4">
          {tables.map((t, idx) => {
            const isRunning = t.status === 'occupied';
            const isSelected = selected?.id === t.id;
            return (
              <motion.button
                key={t.id}
                type="button"
                whileTap={{ scale: 0.985 }}
                onClick={() => setSelectedId(t.id)}
                className={`min-w-0 overflow-hidden rounded-3xl p-4 text-left transition cursor-pointer ${cardCls} ${
                  isSelected ? 'ring-2 ring-caramel-400' : ''
                }`}
              >
                <div className="flex items-center justify-between mb-2.5">
                  <div className="flex items-center gap-2">
                    <span className="font-display text-2xl font-semibold leading-none">{t.code}</span>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                        t.type === 'vip'
                          ? 'bg-[#D9A66C]/25 text-[#D9A66C]'
                          : isDark
                            ? 'bg-white/10 text-ink-muted'
                            : 'bg-[#1A100A]/10 text-[#594336]'
                      }`}
                    >
                      {t.type === 'vip' ? 'VIP Lounge' : 'Reguler'}
                    </span>
                  </div>

                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                      isRunning
                        ? 'bg-felt-600/30 text-felt-400 border border-felt-400/35'
                        : isDark
                          ? 'bg-white/8 text-ink-muted'
                          : 'bg-[#1A100A]/8 text-[#594336]'
                    }`}
                  >
                    {isRunning ? 'Bermain' : 'Tersedia'}
                  </span>
                </div>

                <BilliardTableTopDown
                  felt={t.type === 'vip' ? '#145338' : '#17734a'}
                  wood={t.type === 'vip' ? '#3d1e0e' : '#4e2a17'}
                  isRunning={isRunning}
                  seed={idx + 1}
                  ariaLabel={`Meja biliar ${t.code}`}
                />

                <div className="mt-3 flex items-center justify-between text-xs tabular-nums">
                  {isRunning && t.activeSession ? (
                    <>
                      <span className="inline-flex items-center gap-1.5 font-semibold text-felt-400">
                        <Clock className="w-3.5 h-3.5" />
                        <span>{formatDuration(t.activeSession.startedAt, nowMs)}</span>
                      </span>
                      <span className={`font-bold ${accentText}`}>
                        Est. {formatRp(t.activeSession.liveCharge?.totalAmount ?? 0)}
                      </span>
                    </>
                  ) : (
                    <span className={subtleText}>Ketuk untuk membuka detail &amp; mulai sesi</span>
                  )}
                </div>
              </motion.button>
            );
          })}
        </section>

        {/* Right: K5 Detail Meja Side Panel */}
        <aside className={`lg:col-span-4 min-w-0 rounded-3xl p-5 space-y-4 lg:sticky lg:top-20 ${cardCls}`}>
          {!selected ? (
            <div className={`py-10 text-center text-xs ${subtleText}`}>
              Pilih salah satu meja biliar di sebelah kiri.
            </div>
          ) : (
            <>
              <div className="flex items-start justify-between gap-2 pb-3 border-b border-border-subtle">
                <div>
                  <div className="text-[11px] uppercase tracking-wider font-semibold text-caramel-400">
                    K5 · Detail Meja
                  </div>
                  <h2 className="font-display text-3xl font-semibold mt-0.5">
                    Meja {selected.code}
                  </h2>
                  <p className={`text-xs ${subtleText}`}>
                    {selected.type === 'vip' ? 'VIP Lounge 9-Feet' : 'Meja Reguler 9-Feet'}
                  </p>
                </div>
                <span
                  className={`rounded-full px-3 py-1 text-xs font-bold ${
                    selected.status === 'occupied'
                      ? 'bg-felt-600/30 text-felt-400'
                      : 'bg-caramel-400/20 text-caramel-400'
                  }`}
                >
                  {selected.status === 'occupied' ? 'Aktif' : 'Tersedia'}
                </span>
              </div>

              {selected.status === 'available' ? (
                <div className="space-y-4">
                  <div className={`rounded-2xl p-4 text-xs leading-relaxed ${subCls}`}>
                    Meja siap digunakan. Tarif akan dihitung otomatis berdasarkan hari operasional,
                    pembulatan 15 menit, dan durasi minimum 60 menit (TDD §7.4).
                  </div>

                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => handleStart(selected)}
                    className="w-full min-h-[48px] rounded-full bg-[#D9A66C] hover:bg-[#E8C79F] text-[#1A100A] text-sm font-bold inline-flex items-center justify-center gap-2 shadow-lg disabled:opacity-40 cursor-pointer"
                  >
                    <Play className="w-4 h-4" />
                    <span>{busyAction ? 'Memulai...' : `Mulai Sesi Meja ${selected.code}`}</span>
                  </button>
                </div>
              ) : (
                selected.activeSession && (
                  <div className="space-y-4">
                    <div className={`rounded-2xl p-4 space-y-2 ${subCls}`}>
                      <div className="flex justify-between text-xs">
                        <span className={subtleText}>Mulai Bermain</span>
                        <span className="font-semibold tabular-nums">
                          {new Date(selected.activeSession.startedAt).toLocaleTimeString('id-ID', {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>
                      <div className="flex justify-between items-center">
                        <span className={`text-xs ${subtleText}`}>Durasi Berjalan</span>
                        <span className="text-xl font-bold tabular-nums text-felt-400">
                          {formatDuration(selected.activeSession.startedAt, nowMs)}
                        </span>
                      </div>
                      <div className="flex justify-between items-center pt-2 border-t border-border-subtle">
                        <span className={`text-xs ${subtleText}`}>Estimasi Sewa Meja</span>
                        <span className={`text-lg font-bold tabular-nums ${accentText}`}>
                          {formatRp(selected.activeSession.liveCharge?.totalAmount ?? 0)}
                        </span>
                      </div>
                    </div>

                    {availableTargets.length > 0 && (
                      <div className="space-y-2">
                        <label className={`block text-[11px] font-semibold uppercase tracking-wider ${subtleText}`}>
                          Pindah ke Meja Tersedia
                        </label>
                        <div className="flex gap-2">
                          <select
                            value={moveTargetId || availableTargets[0]?.id}
                            onChange={(e) => setMoveTargetId(e.target.value)}
                            className={`flex-1 min-h-[42px] rounded-full px-3.5 text-xs font-semibold outline-none ${subCls}`}
                          >
                            {availableTargets.map((at) => (
                              <option key={at.id} value={at.id} className="bg-[#18100C] text-[#F5ECE2]">
                                {at.code} ({at.type === 'vip' ? 'VIP' : 'Reguler'})
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            disabled={busyAction}
                            onClick={() => handleMove(selected)}
                            className={`min-h-[42px] px-4 rounded-full text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer ${subCls}`}
                          >
                            <ArrowRightLeft className="w-3.5 h-3.5 text-caramel-400" />
                            <span>Pindah</span>
                          </button>
                        </div>
                      </div>
                    )}

                    <button
                      type="button"
                      disabled={busyAction}
                      onClick={() => handleEnd(selected)}
                      className={`w-full min-h-[48px] rounded-full text-sm font-bold inline-flex items-center justify-center gap-2 transition cursor-pointer ${
                        confirmEndId === selected.id
                          ? 'bg-rose-600 text-white shadow-lg'
                          : 'bg-[#D9A66C] hover:bg-[#E8C79F] text-[#1A100A]'
                      }`}
                    >
                      <Square className="w-4 h-4" />
                      <span>
                        {confirmEndId === selected.id
                          ? 'Yakin Akhiri Sesi?'
                          : 'Akhiri Sesi & Hitung Tagihan'}
                      </span>
                    </button>
                  </div>
                )
              )}
            </>
          )}
        </aside>
      </div>
    </div>
  );
}
