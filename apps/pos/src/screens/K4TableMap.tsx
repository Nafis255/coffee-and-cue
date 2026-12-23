import { useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowRightLeft,
  CheckCircle2,
  Clock,
  CreditCard,
  Play,
  Plus,
  Radio,
  RefreshCw,
  Square,
  WifiOff,
} from 'lucide-react';
import { calculateSessionCharge } from '@coffee-and-cue/shared';
import { BilliardTableTopDown } from '../components/BilliardTableTopDown.js';
import type {
  LocalOrder,
  LocalOutletSettings,
  LocalPlayTable,
  LocalRatePlan,
} from '../lib/db.js';
import { formatRp } from '../lib/sync.js';

interface K4TableMapProps {
  tables: LocalPlayTable[];
  ratePlans: LocalRatePlan[];
  orders: LocalOrder[];
  outletSettings: LocalOutletSettings;
  isOffline: boolean;
  theme: 'night' | 'day';
  onRunningCountChange?: (count: number) => void;
  onStartTable: (table: LocalPlayTable) => Promise<void>;
  onMoveTable: (fromTable: LocalPlayTable, toTable: LocalPlayTable) => Promise<void>;
  onEndTable: (
    table: LocalPlayTable
  ) => Promise<{ order: LocalOrder; billedMinutes: number; amount: number }>;
  onAddFnbToOrder: (order: LocalOrder) => void;
  onPayOrder: (order: LocalOrder) => void;
  onRefreshSync: () => Promise<void>;
}

function formatDuration(startedAtIso: string, nowMs: number): string {
  const diffSec = Math.max(0, Math.floor((nowMs - new Date(startedAtIso).getTime()) / 1000));
  const h = Math.floor(diffSec / 3600);
  const m = Math.floor((diffSec % 3600) / 60);
  const s = diffSec % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function K4TableMap({
  tables,
  ratePlans,
  orders,
  outletSettings,
  isOffline,
  theme,
  onRunningCountChange,
  onStartTable,
  onMoveTable,
  onEndTable,
  onAddFnbToOrder,
  onPayOrder,
  onRefreshSync,
}: K4TableMapProps) {
  const isDark = theme === 'night';
  const activeTables = useMemo(() => tables.filter((t) => t.active), [tables]);
  const [selectedId, setSelectedId] = useState<string>(activeTables[0]?.id ?? '');
  const [moveTargetId, setMoveTargetId] = useState<string>('');
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [sseConnected, setSseConnected] = useState(false);
  const [busyAction, setBusyAction] = useState(false);
  const [confirmEndId, setConfirmEndId] = useState<string | null>(null);
  const [lastEndedOrder, setLastEndedOrder] = useState<LocalOrder | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!selectedId && activeTables[0]) {
      setSelectedId(activeTables[0].id);
    }
  }, [activeTables, selectedId]);

  useEffect(() => {
    const tick = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(tick);
  }, []);

  // Realtime SSE subscription (/api/v1/events) when online for 2-screen instant sync
  useEffect(() => {
    if (isOffline) {
      setSseConnected(false);
      return;
    }
    const es = new EventSource('/api/v1/events');
    es.addEventListener('connected', () => setSseConnected(true));
    es.addEventListener('table.updated', () => void onRefreshSync());
    es.addEventListener('master.changed', () => void onRefreshSync());
    es.onerror = () => setSseConnected(false);
    return () => {
      es.close();
      setSseConnected(false);
    };
  }, [isOffline, onRefreshSync]);

  // Map running sessions directly from local offline-first orders (ADR-03 / POS-11)
  const tableViews = useMemo(() => {
    const nowDate = new Date(nowMs);
    return activeTables.map((t) => {
      let runningOrder: LocalOrder | null = null;
      let runningSession: NonNullable<LocalOrder['sessions']>[number] | null = null;

      for (const ord of orders) {
        if (ord.status !== 'open' || !ord.sessions) continue;
        const found = ord.sessions.find((s) => s.tableId === t.id && s.endedAt === null);
        if (found) {
          runningOrder = ord;
          runningSession = found;
          break;
        }
      }

      let liveEstimate = 0;
      let liveBreakdown: Array<{ label: string; minutes: number; amount: number }> = [];
      if (runningSession) {
        const startDt = new Date(runningSession.startedAt);
        const endDt = nowDate > startDt ? nowDate : new Date(startDt.getTime() + 60_000);
        try {
          const calc = calculateSessionCharge({
            tableType: t.type,
            startedAt: startDt,
            endedAt: endDt,
            ratePlans,
            openTime: outletSettings.openTime,
            closeTime: outletSettings.closeTime,
            roundUpMinutes: outletSettings.sessionRoundUpMinutes,
            minimumMinutes: outletSettings.sessionMinimumMinutes,
            holidays: outletSettings.holidays,
          });
          liveEstimate = calc.totalAmount;
          liveBreakdown = calc.rows.map((r) => ({
            label: r.planName,
            minutes: r.minutes,
            amount: r.amount,
          }));
        } catch {
          liveEstimate = t.type === 'vip' ? 85_000 : 45_000;
        }
      }

      return {
        ...t,
        status: runningSession ? ('occupied' as const) : ('available' as const),
        runningOrder,
        runningSession,
        liveEstimate,
        liveBreakdown,
      };
    });
  }, [activeTables, orders, ratePlans, nowMs]);

  const runningCount = tableViews.filter((t) => t.status === 'occupied').length;

  useEffect(() => {
    onRunningCountChange?.(runningCount);
  }, [runningCount, onRunningCountChange]);

  const selected = tableViews.find((t) => t.id === selectedId) ?? tableViews[0];
  const availableTargets = tableViews.filter(
    (t) => t.status === 'available' && t.id !== selected?.id
  );

  const handleStart = async (table: LocalPlayTable) => {
    setBusyAction(true);
    setError(null);
    setNotice(null);
    setLastEndedOrder(null);
    try {
      await onStartTable(table);
      setNotice(
        `Sesi meja ${table.code} dimulai (${isOffline ? 'tersimpan offline di IndexedDB' : 'tersinkron lewat /sync/push'}).`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memulai sesi meja');
    } finally {
      setBusyAction(false);
    }
  };

  const handleMove = async (fromTable: LocalPlayTable) => {
    const targetId = moveTargetId || availableTargets[0]?.id;
    const toTable = availableTargets.find((t) => t.id === targetId);
    if (!toTable) return;
    setBusyAction(true);
    setError(null);
    setNotice(null);
    try {
      await onMoveTable(fromTable, toTable);
      setSelectedId(toTable.id);
      setMoveTargetId('');
      setNotice(`Sesi dipindahkan dari ${fromTable.code} ke ${toTable.code} dalam pesanan yang sama.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memindahkan meja');
    } finally {
      setBusyAction(false);
    }
  };

  const handleEnd = async (table: LocalPlayTable) => {
    if (confirmEndId !== table.id) {
      setConfirmEndId(table.id);
      window.setTimeout(() => {
        setConfirmEndId((curr) => (curr === table.id ? null : curr));
      }, 4000);
      return;
    }
    setConfirmEndId(null);
    setBusyAction(true);
    setError(null);
    setNotice(null);
    try {
      const res = await onEndTable(table);
      setLastEndedOrder(res.order);
      setNotice(
        `Sesi ${table.code} selesai (${res.billedMinutes} mnt · Sewa ${formatRp(res.amount)} · Total Tagihan ${formatRp(res.order.total)}).`
      );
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

  return (
    <div className="max-w-[1440px] mx-auto px-3 sm:px-6 py-4 sm:py-5 space-y-4">
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-semibold leading-none">
            K4 · Denah Meja Biliar 9-Feet
          </h1>
          <p className={`text-xs mt-1 ${subtleText}`}>
            {runningCount} dari {tableViews.length} meja sedang bermain · Berjalan 100% offline-first
            via /sync/push.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold border ${
              isOffline
                ? 'bg-amber-500/15 border-amber-400/40 text-amber-300'
                : sseConnected
                  ? 'bg-felt-600/25 border-felt-400/40 text-felt-400'
                  : 'bg-white/10 border-white/15 text-ink-muted'
            }`}
          >
            {isOffline ? (
              <>
                <WifiOff className="w-3.5 h-3.5" />
                <span>Offline Lokal</span>
              </>
            ) : (
              <>
                <Radio className={`w-3.5 h-3.5 ${sseConnected ? 'animate-pulse' : ''}`} />
                <span>{sseConnected ? 'Realtime Aktif' : 'Siap Sinkron'}</span>
              </>
            )}
          </span>

          <button
            type="button"
            onClick={() => void onRefreshSync()}
            className={`min-h-[38px] px-3.5 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${subCls}`}
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Sinkronkan</span>
          </button>
        </div>
      </div>

      {notice && (
        <div className="rounded-2xl bg-[#163B28] text-[#F5ECE2] px-4 py-3 text-xs font-semibold flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-[#5EB585] shrink-0" />
            <span>{notice}</span>
          </div>
          {lastEndedOrder && (
            <button
              type="button"
              onClick={() => onPayOrder(lastEndedOrder)}
              className="rounded-full bg-[#D9A66C] text-[#1A100A] px-3.5 py-1.5 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <CreditCard className="w-3.5 h-3.5" />
              <span>Bayar Tagihan Meja (K6)</span>
            </button>
          )}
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
          {tableViews.map((t, idx) => {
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
                  {isRunning && t.runningSession ? (
                    <>
                      <span className="inline-flex items-center gap-1.5 font-semibold text-felt-400">
                        <Clock className="w-3.5 h-3.5" />
                        <span>{formatDuration(t.runningSession.startedAt, nowMs)}</span>
                      </span>
                      <span className={`font-bold ${accentText}`}>
                        Est. {formatRp(t.liveEstimate)}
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
                    Meja siap digunakan. Tarif dihitung otomatis per menit berdasarkan hari
                    operasional 06.00 WITA, pembulatan 15 menit, dan durasi minimum 60 menit.
                  </div>

                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => void handleStart(selected)}
                    className="w-full min-h-[48px] rounded-full bg-[#D9A66C] hover:bg-[#E8C79F] text-[#1A100A] text-sm font-bold inline-flex items-center justify-center gap-2 shadow-lg disabled:opacity-40 cursor-pointer"
                  >
                    <Play className="w-4 h-4" />
                    <span>{busyAction ? 'Memulai...' : `Mulai Sesi Meja ${selected.code}`}</span>
                  </button>
                </div>
              ) : (
                selected.runningSession &&
                selected.runningOrder && (
                  <div className="space-y-4">
                    <div className={`rounded-2xl p-4 space-y-2 ${subCls}`}>
                      <div className="flex justify-between text-xs">
                        <span className={subtleText}>Mulai Bermain</span>
                        <span className="font-semibold tabular-nums">
                          {new Date(selected.runningSession.startedAt).toLocaleTimeString('id-ID', {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>
                      <div className="flex justify-between items-center">
                        <span className={`text-xs ${subtleText}`}>Durasi Berjalan</span>
                        <span className="text-xl font-bold tabular-nums text-felt-400">
                          {formatDuration(selected.runningSession.startedAt, nowMs)}
                        </span>
                      </div>
                      <div className="flex justify-between items-center pt-2 border-t border-border-subtle">
                        <span className={`text-xs ${subtleText}`}>Estimasi Sewa Meja</span>
                        <span className={`text-lg font-bold tabular-nums ${accentText}`}>
                          {formatRp(selected.liveEstimate)}
                        </span>
                      </div>
                      {selected.liveBreakdown.length > 0 && (
                        <div className="space-y-1 pt-1.5 border-t border-dashed border-border-subtle text-[11px]">
                          {selected.liveBreakdown.map((rb, idx) => (
                            <div key={idx} className={`flex justify-between ${subtleText}`}>
                              <span>
                                • {rb.label} ({rb.minutes} mnt)
                              </span>
                              <span className="tabular-nums font-semibold">
                                {formatRp(rb.amount)}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* TBL-05: F&B items attached to the same table order */}
                    <div className={`rounded-2xl p-3.5 space-y-2 ${subCls}`}>
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold">Pesanan F&amp;B Meja Ini</span>
                        <button
                          type="button"
                          onClick={() => onAddFnbToOrder(selected.runningOrder!)}
                          className="inline-flex items-center gap-1 rounded-full bg-[#D9A66C]/20 text-[#D9A66C] px-2.5 py-1 text-[11px] font-bold cursor-pointer"
                        >
                          <Plus className="w-3 h-3" />
                          <span>Tambah F&amp;B</span>
                        </button>
                      </div>
                      {selected.runningOrder.items.filter((i) => i.status === 'active').length ===
                      0 ? (
                        <p className={`text-[11px] ${subtleText}`}>
                          Belum ada F&amp;B ditambahkan ke tagihan meja ini.
                        </p>
                      ) : (
                        <div className="space-y-1 text-xs tabular-nums">
                          {selected.runningOrder.items
                            .filter((i) => i.status === 'active')
                            .map((it) => (
                              <div key={it.id} className="flex justify-between">
                                <span>
                                  {it.qty}× {it.name}
                                </span>
                                <span className="font-semibold">
                                  {formatRp(it.qty * it.unitPrice)}
                                </span>
                              </div>
                            ))}
                        </div>
                      )}
                    </div>

                    {availableTargets.length > 0 && (
                      <div className="space-y-2">
                        <label
                          className={`block text-[11px] font-semibold uppercase tracking-wider ${subtleText}`}
                        >
                          Pindah ke Meja Tersedia
                        </label>
                        <div className="flex gap-2">
                          <select
                            value={moveTargetId || availableTargets[0]?.id}
                            onChange={(e) => setMoveTargetId(e.target.value)}
                            className={`flex-1 min-h-[42px] rounded-full px-3.5 text-xs font-semibold outline-none ${subCls}`}
                          >
                            {availableTargets.map((at) => (
                              <option
                                key={at.id}
                                value={at.id}
                                className="bg-[#18100C] text-[#F5ECE2]"
                              >
                                {at.code} ({at.type === 'vip' ? 'VIP' : 'Reguler'})
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            disabled={busyAction}
                            onClick={() => void handleMove(selected)}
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
                      onClick={() => void handleEnd(selected)}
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
