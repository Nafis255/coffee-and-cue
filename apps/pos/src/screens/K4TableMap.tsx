import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  ArrowRightLeft,
  Clock,
  CreditCard,
  Play,
  Plus,
  RefreshCw,
  Square,
} from 'lucide-react';
import { calculateSessionCharge, can } from '@coffee-and-cue/shared';
import { BilliardTableTopDown } from '../components/BilliardTableTopDown.js';
import { ManagerPinModal } from '../components/ManagerPinModal.js';
import type { PosNotifyInput } from '../components/PosToast.js';
import type {
  LocalOrder,
  LocalOutletSettings,
  LocalPlayTable,
  LocalRatePlan,
  LocalUser,
} from '../lib/db.js';
import { formatRp } from '../lib/sync.js';

interface K4TableMapProps {
  tables: LocalPlayTable[];
  ratePlans: LocalRatePlan[];
  orders: LocalOrder[];
  activeUser: LocalUser;
  users: LocalUser[];
  outletSettings: LocalOutletSettings;
  isOffline: boolean;
  theme: 'night' | 'day';
  onRunningCountChange?: (count: number) => void;
  onStartTable: (
    table: LocalPlayTable,
    opts?: { plannedMinutes?: number | null; payUpfront?: boolean }
  ) => Promise<LocalOrder>;
  onExtendTable: (table: LocalPlayTable, addMinutes: number) => Promise<void>;
  onMoveTable: (
    fromTable: LocalPlayTable,
    toTable: LocalPlayTable,
    approver?: LocalUser
  ) => Promise<void>;
  onEndTable: (
    table: LocalPlayTable
  ) => Promise<{ order: LocalOrder; billedMinutes: number; amount: number }>;
  onAddFnbToOrder: (order: LocalOrder) => void;
  onPayOrder: (order: LocalOrder) => void;
  onRefreshSync: () => Promise<void>;
  onNotify?: (toast: PosNotifyInput) => void;
}

function formatDuration(startedAtIso: string, nowMs: number): string {
  const diffSec = Math.max(0, Math.floor((nowMs - new Date(startedAtIso).getTime()) / 1000));
  const h = Math.floor(diffSec / 3600);
  const m = Math.floor((diffSec % 3600) / 60);
  const s = diffSec % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function formatCountdown(startedAtIso: string, plannedMinutes: number, nowMs: number) {
  const targetMs = new Date(startedAtIso).getTime() + plannedMinutes * 60_000;
  const remainingSec = Math.floor((targetMs - nowMs) / 1000);
  const clamped = Math.max(0, remainingSec);
  const h = Math.floor(clamped / 3600);
  const m = Math.floor((clamped % 3600) / 60);
  const s = clamped % 60;
  return {
    label: `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`,
    remainingSec,
    isWarning: remainingSec > 0 && remainingSec <= 15 * 60,
    isExpired: remainingSec <= 0,
  };
}

export function K4TableMap({
  tables,
  ratePlans,
  orders,
  activeUser,
  users,
  outletSettings,
  isOffline: _isOffline,
  theme,
  onRunningCountChange,
  onStartTable,
  onExtendTable,
  onMoveTable,
  onEndTable,
  onAddFnbToOrder,
  onPayOrder,
  onRefreshSync,
  onNotify,
}: K4TableMapProps) {
  const isDark = theme === 'night';
  const activeTables = useMemo(() => tables.filter((t) => t.active), [tables]);
  const [selectedId, setSelectedId] = useState<string>(activeTables[0]?.id ?? '');
  const [startMode, setStartMode] = useState<'countdown' | 'open'>('countdown');
  const [plannedMinutesText, setPlannedMinutesText] = useState<string>('60');
  const plannedMinutesInput = Math.min(
    1440,
    Math.max(15, Number.parseInt(plannedMinutesText || '60', 10) || 60)
  );
  const [moveTargetId, setMoveTargetId] = useState<string>('');
  const [nowMs, setNowMs] = useState(() => Date.now());
  const detailPanelRef = useRef<HTMLElement | null>(null);
  const [busyAction, setBusyAction] = useState(false);
  const [confirmEndId, setConfirmEndId] = useState<string | null>(null);
  const [pendingTierMove, setPendingTierMove] = useState<{
    fromTable: LocalPlayTable;
    toTable: LocalPlayTable;
  } | null>(null);

  useEffect(() => {
    if (!selectedId && activeTables[0]) {
      setSelectedId(activeTables[0].id);
    }
  }, [activeTables, selectedId]);

  const hasAnyRunningSession = useMemo(
    () =>
      orders.some(
        (ord) => ord.status !== 'void' && (ord.sessions ?? []).some((s) => s.endedAt === null)
      ),
    [orders]
  );

  useEffect(() => {
    if (!hasAnyRunningSession) return;
    setNowMs(Date.now());
    const tick = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(tick);
  }, [hasAnyRunningSession]);

  // Map running sessions directly from local offline-first orders (ADR-03 / POS-11)
  const tableViews = useMemo(() => {
    const nowDate = new Date(nowMs);
    return activeTables.map((t) => {
      let runningOrder: LocalOrder | null = null;
      let runningSession: NonNullable<LocalOrder['sessions']>[number] | null = null;

      for (const ord of orders) {
        if (ord.status === 'void' || !ord.sessions) continue;
        const found = ord.sessions.find((s) => s.tableId === t.id && s.endedAt === null);
        if (found) {
          runningOrder = ord;
          runningSession = found;
          break;
        }
      }

      let liveEstimate = 0;
      let liveBreakdown: Array<{ label: string; minutes: number; amount: number }> = [];
      let countdown: ReturnType<typeof formatCountdown> | null = null;

      if (runningSession) {
        const startDt = new Date(runningSession.startedAt);
        const plannedMin =
          runningSession.plannedMinutes && runningSession.plannedMinutes > 0
            ? runningSession.plannedMinutes
            : null;
        if (plannedMin !== null) {
          countdown = formatCountdown(runningSession.startedAt, plannedMin, nowMs);
          const isTransferredPrepaid = runningSession.rateBreakdown.some(
            (r) => r.note === 'transferred_prepaid'
          );
          if (runningSession.amount > 0 || isTransferredPrepaid) {
            liveEstimate = runningSession.amount;
            liveBreakdown = runningSession.rateBreakdown.filter(
              (r) => r.note !== 'transferred_prepaid'
            );
          } else {
            try {
              const calc = calculateSessionCharge({
                tableType: t.type,
                startedAt: startDt,
                endedAt: new Date(startDt.getTime() + plannedMin * 60_000),
                ratePlans,
                openTime: outletSettings.openTime,
                closeTime: outletSettings.closeTime,
                operationalDayStartHour: outletSettings.dayStartHour,
                utcOffsetMinutes: outletSettings.utcOffsetMinutes,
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
        } else {
          const endDt = nowDate > startDt ? nowDate : new Date(startDt.getTime() + 60_000);
          try {
            const calc = calculateSessionCharge({
              tableType: t.type,
              startedAt: startDt,
              endedAt: endDt,
              ratePlans,
              openTime: outletSettings.openTime,
              closeTime: outletSettings.closeTime,
              operationalDayStartHour: outletSettings.dayStartHour,
              utcOffsetMinutes: outletSettings.utcOffsetMinutes,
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
      }

      return {
        ...t,
        status: runningSession ? ('occupied' as const) : ('available' as const),
        runningOrder,
        runningSession,
        liveEstimate,
        liveBreakdown,
        countdown,
      };
    });
  }, [activeTables, orders, ratePlans, nowMs, outletSettings]);

  const runningCount = tableViews.filter((t) => t.status === 'occupied').length;

  useEffect(() => {
    onRunningCountChange?.(runningCount);
  }, [runningCount, onRunningCountChange]);

  const selected = tableViews.find((t) => t.id === selectedId) ?? tableViews[0];
  const availableTargets = tableViews.filter(
    (t) => t.status === 'available' && t.id !== selected?.id
  );

  const previewPackageCharge = useMemo(() => {
    if (!selected || selected.status !== 'available' || startMode !== 'countdown') return null;
    try {
      const startDt = new Date(nowMs);
      const endDt = new Date(nowMs + Math.max(15, plannedMinutesInput) * 60_000);
      return calculateSessionCharge({
        tableType: selected.type,
        startedAt: startDt,
        endedAt: endDt,
        ratePlans,
        openTime: outletSettings.openTime,
        closeTime: outletSettings.closeTime,
        operationalDayStartHour: outletSettings.dayStartHour,
        utcOffsetMinutes: outletSettings.utcOffsetMinutes,
        roundUpMinutes: outletSettings.sessionRoundUpMinutes,
        minimumMinutes: outletSettings.sessionMinimumMinutes,
        holidays: outletSettings.holidays,
      });
    } catch {
      return null;
    }
  }, [selected, startMode, plannedMinutesInput, ratePlans, outletSettings, Math.floor(nowMs / 60_000)]);

  const handleStart = async (table: LocalPlayTable, payUpfront = false) => {
    setBusyAction(true);
    try {
      const plannedMinutes =
        startMode === 'countdown' ? Math.max(15, Math.round(plannedMinutesInput)) : null;
      await onStartTable(table, { plannedMinutes, payUpfront });
      if (!payUpfront) {
        onNotify?.({
          tone: 'success',
          message: plannedMinutes
            ? `Sesi paket ${plannedMinutes} menit meja ${table.code} dimulai.`
            : `Sesi Main Bebas meja ${table.code} dimulai.`,
        });
      }
    } catch (err) {
      onNotify?.({
        tone: 'error',
        message: err instanceof Error ? err.message : 'Gagal memulai sesi meja.',
      });
    } finally {
      setBusyAction(false);
    }
  };

  const handleExtend = async (table: LocalPlayTable, addMinutes: number) => {
    setBusyAction(true);
    try {
      await onExtendTable(table, addMinutes);
      onNotify?.({
        tone: 'success',
        message: `Waktu meja ${table.code} diperpanjang +${addMinutes} menit.`,
      });
    } catch (err) {
      onNotify?.({
        tone: 'error',
        message: err instanceof Error ? err.message : 'Gagal memperpanjang waktu.',
      });
    } finally {
      setBusyAction(false);
    }
  };

  const executeMove = async (
    fromTable: LocalPlayTable,
    toTable: LocalPlayTable,
    approver?: LocalUser
  ) => {
    setBusyAction(true);
    try {
      await onMoveTable(fromTable, toTable, approver);
      setSelectedId(toTable.id);
      setMoveTargetId('');
      onNotify?.({
        tone: 'success',
        message: `Sesi dipindahkan dari ${fromTable.code} ke ${toTable.code} dalam pesanan yang sama.`,
      });
    } catch (err) {
      onNotify?.({
        tone: 'error',
        message: err instanceof Error ? err.message : 'Gagal memindahkan meja.',
      });
    } finally {
      setBusyAction(false);
    }
  };

  const handleMove = async (fromTable: LocalPlayTable) => {
    const targetId = moveTargetId || availableTargets[0]?.id;
    const toTable = availableTargets.find((t) => t.id === targetId);
    if (!toTable) return;
    const fromView = tableViews.find((v) => v.id === fromTable.id);
    const isPrepaidSession = Boolean(
      fromView?.runningSession?.plannedMinutes && fromView.runningSession.plannedMinutes > 0
    );
    if (
      isPrepaidSession &&
      fromTable.type !== toTable.type &&
      !can(activeUser.role, 'pos:discount_over_limit')
    ) {
      setPendingTierMove({ fromTable, toTable });
      return;
    }
    await executeMove(fromTable, toTable);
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
    try {
      const res = await onEndTable(table);
      onNotify?.({
        tone: 'success',
        durationMs: res.order.status === 'open' ? 7000 : 4000,
        message: `Sesi ${table.code} selesai (${res.billedMinutes} mnt · Sewa ${formatRp(res.amount)} · Total ${formatRp(res.order.total)}).`,
        ...(res.order.status === 'open'
          ? {
              action: {
                label: 'Bayar Tagihan Meja',
                onClick: () => onPayOrder(res.order),
              },
            }
          : {}),
      });
    } catch (err) {
      onNotify?.({
        tone: 'error',
        message: err instanceof Error ? err.message : 'Gagal mengakhiri sesi.',
      });
    } finally {
      setBusyAction(false);
    }
  };

  const cardCls = isDark ? 'pos-card-night text-ink-primary' : 'pos-card-day text-ink-parchment';
  const subCls = isDark
    ? 'glass-dark-subtle border border-border-subtle text-ink-primary'
    : 'pos-day-sub text-ink-parchment';
  const subtleText = isDark ? 'text-ink-muted' : 'text-[#5C4536]';
  const accentText = isDark ? 'text-caramel-400' : 'text-[#7C4A1D]';
  const dividerCls = isDark ? 'border-border-subtle' : 'border-[#2A1D15]/15';
  const expiredTables = tableViews.filter((t) => t.status === 'occupied' && t.countdown?.isExpired);
  const handleSelectTable = (tableId: string) => {
    setSelectedId(tableId);
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      window.setTimeout(() => {
        detailPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 60);
    }
  };

  return (
    <div className="max-w-[1440px] mx-auto px-3 sm:px-6 py-4 sm:py-5 space-y-4">
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-semibold leading-none">
            Denah Meja Biliar 9-Feet
          </h1>
          <p className={`text-xs mt-1 ${subtleText}`}>
            {runningCount} dari {tableViews.length} meja sedang bermain · Tetap bisa dipakai saat
            internet mati
          </p>
        </div>

        <button
          type="button"
          onClick={() => void onRefreshSync()}
          className={`min-h-[44px] px-4 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${subCls}`}
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Sinkronkan</span>
        </button>
      </div>

      {expiredTables.length > 0 && (
        <div
          role="alert"
          className={`rounded-2xl border px-4 py-3 text-xs font-bold flex flex-wrap items-center justify-between gap-2 ${
            isDark
              ? 'bg-rose-500/15 border-rose-400/45 text-rose-200'
              : 'bg-rose-100 border-rose-500/40 text-rose-900'
          }`}
        >
          <span className="inline-flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>
              Waktu paket habis untuk meja:{' '}
              {expiredTables.map((t) => t.code).join(', ')}. Segera akhiri atau perpanjang sesi.
            </span>
          </span>
          <button
            type="button"
            onClick={() => handleSelectTable(expiredTables[0]!.id)}
            className="min-h-[36px] rounded-full bg-rose-600 text-white px-3.5 text-[11px] font-bold cursor-pointer"
          >
            Buka {expiredTables[0]!.code}
          </button>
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
                onClick={() => handleSelectTable(t.id)}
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
                          ? isDark
                            ? 'bg-[#D9A66C]/25 text-[#D9A66C]'
                            : 'bg-[#7C4A1D]/15 text-[#7C4A1D]'
                          : isDark
                            ? 'bg-white/10 text-ink-muted'
                            : 'bg-[#1A100A]/10 text-[#4A372B]'
                      }`}
                    >
                      {t.type === 'vip' ? 'VIP Lounge' : 'Reguler'}
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5">
                    {isRunning && t.runningOrder?.status === 'paid' && (
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold border ${
                          isDark
                            ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/35'
                            : 'bg-emerald-100 text-emerald-900 border-emerald-700/30'
                        }`}
                      >
                        Lunas
                      </span>
                    )}
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold border ${
                        isRunning
                          ? t.countdown?.isExpired
                            ? isDark
                              ? 'bg-rose-600/30 text-rose-300 border-rose-400/45'
                              : 'bg-rose-100 text-rose-900 border-rose-600/35'
                            : t.countdown?.isWarning
                              ? isDark
                                ? 'bg-amber-500/25 text-amber-300 border-amber-400/45'
                                : 'bg-amber-100 text-amber-950 border-amber-600/40'
                              : isDark
                                ? 'bg-felt-600/30 text-felt-400 border-felt-400/35'
                                : 'bg-emerald-100 text-emerald-900 border-emerald-700/30'
                          : isDark
                            ? 'bg-white/8 text-ink-muted border-transparent'
                            : 'bg-[#1A100A]/8 text-[#594336] border-transparent'
                      }`}
                    >
                      {isRunning
                        ? t.countdown?.isExpired
                          ? 'Waktu Habis'
                          : t.countdown?.isWarning
                            ? 'Hampir Habis'
                            : 'Bermain'
                        : 'Tersedia'}
                    </span>
                  </div>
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
                      <span
                        className={`inline-flex items-center gap-1.5 font-semibold ${
                          t.countdown?.isExpired
                            ? isDark
                              ? 'text-rose-400'
                              : 'text-rose-700'
                            : t.countdown?.isWarning
                              ? isDark
                                ? 'text-amber-300'
                                : 'text-amber-800'
                              : isDark
                                ? 'text-felt-400'
                                : 'text-emerald-800'
                        }`}
                      >
                        <Clock className="w-3.5 h-3.5" />
                        <span>
                          {t.countdown
                            ? t.countdown.isExpired
                              ? '00:00:00 (Habis)'
                              : `Sisa ${t.countdown.label}`
                            : formatDuration(t.runningSession.startedAt, nowMs)}
                        </span>
                      </span>
                      <span className={`font-bold ${accentText}`}>
                        {t.countdown ? 'Paket ' : 'Est. '}
                        {formatRp(t.liveEstimate)}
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
        <aside
          ref={detailPanelRef}
          className={`lg:col-span-4 min-w-0 rounded-3xl p-5 space-y-4 lg:sticky lg:top-20 scroll-mt-20 ${cardCls}`}
        >
          {!selected ? (
            <div className={`py-10 text-center text-xs ${subtleText}`}>
              Pilih salah satu meja biliar di sebelah kiri.
            </div>
          ) : (
            <>
              <div className={`flex items-start justify-between gap-2 pb-3 border-b ${dividerCls}`}>
                <div>
                  <div className={`text-[11px] uppercase tracking-wider font-semibold ${accentText}`}>
                    Detail Meja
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
                      ? isDark
                        ? 'bg-felt-600/30 text-felt-400'
                        : 'bg-emerald-100 text-emerald-900'
                      : isDark
                        ? 'bg-caramel-400/20 text-caramel-300'
                        : 'bg-[#7C4A1D]/15 text-[#7C4A1D]'
                  }`}
                >
                  {selected.status === 'occupied' ? 'Aktif' : 'Tersedia'}
                </span>
              </div>

              {selected.status === 'available' ? (
                <div className="space-y-4">
                  {/* Dual Mode Selector: Timer Mundur (Paket) vs Open Time */}
                  <div className={`grid grid-cols-2 gap-1 p-1 rounded-full ${subCls}`}>
                    {(
                      [
                        { id: 'countdown', label: 'Paket Jam' },
                        { id: 'open', label: 'Main Bebas' },
                      ] as const
                    ).map((m) => {
                      const active = startMode === m.id;
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => setStartMode(m.id)}
                          className={`relative min-h-[44px] rounded-full text-xs font-bold transition-colors cursor-pointer ${
                            active ? 'text-[#1A100A]' : subtleText
                          }`}
                        >
                          {active && (
                            <motion.span
                              layoutId="k4-start-mode-pill"
                              transition={{ type: 'spring', stiffness: 460, damping: 32 }}
                              className="absolute inset-0 rounded-full bg-[#D9A66C] shadow"
                            />
                          )}
                          <span className="relative z-10">{m.label}</span>
                        </button>
                      );
                    })}
                  </div>

                  <AnimatePresence mode="wait" initial={false}>
                    {startMode === 'countdown' ? (
                      <motion.div
                        key="mode-countdown"
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -6 }}
                        transition={{ duration: 0.16 }}
                        className="space-y-3"
                      >
                        <div className={`rounded-2xl p-4 space-y-3 ${subCls}`}>
                          <div className={`text-[11px] font-semibold uppercase tracking-wider ${accentText}`}>
                            Pilih Durasi Paket
                          </div>
                          <div className="grid grid-cols-4 gap-1.5">
                            {[60, 120, 180, 240].map((mins) => (
                              <motion.button
                                key={mins}
                                type="button"
                                whileTap={{ scale: 0.95 }}
                                onClick={() => setPlannedMinutesText(String(mins))}
                                className={`min-h-[44px] rounded-full text-xs font-bold transition-colors cursor-pointer ${
                                  plannedMinutesInput === mins
                                    ? 'bg-[#D9A66C] text-[#1A100A] shadow'
                                    : isDark
                                      ? 'bg-white/8 hover:bg-white/15 text-ink-primary'
                                      : 'bg-[#1A100A]/8 hover:bg-[#1A100A]/15 text-[#1A100A]'
                                }`}
                              >
                                {mins / 60} Jam
                              </motion.button>
                            ))}
                          </div>
                          <div className="flex items-center justify-between gap-2 text-xs pt-1">
                            <span className={subtleText}>Durasi khusus (menit)</span>
                            <input
                              type="text"
                              inputMode="numeric"
                              aria-label="Durasi paket dalam menit"
                              value={plannedMinutesText}
                              onChange={(e) =>
                                setPlannedMinutesText(e.target.value.replace(/\D/g, '').slice(0, 4))
                              }
                              onBlur={() =>
                                setPlannedMinutesText(String(plannedMinutesInput))
                              }
                              className={`w-24 rounded-full px-3 py-1.5 text-right font-semibold tabular-nums outline-none border ${
                                isDark
                                  ? 'bg-black/30 border-border-subtle text-ink-primary focus:border-caramel-400'
                                  : 'bg-white border-roast-600/20 text-[#1A100A] focus:border-caramel-600'
                              }`}
                            />
                          </div>
                          {previewPackageCharge && (
                            <div className="pt-2 border-t border-border-subtle flex items-center justify-between text-xs tabular-nums">
                              <span className={subtleText}>Biaya Paket (Terkunci)</span>
                              <span className={`text-base font-bold ${accentText}`}>
                                {formatRp(previewPackageCharge.totalAmount)}
                              </span>
                            </div>
                          )}
                        </div>

                        <motion.button
                          type="button"
                          whileTap={{ scale: 0.98 }}
                          disabled={busyAction}
                          onClick={() => void handleStart(selected, false)}
                          className="w-full min-h-[46px] rounded-full bg-[#D9A66C] hover:bg-[#E8C79F] text-[#1A100A] text-sm font-bold inline-flex items-center justify-center gap-2 shadow-lg transition-colors disabled:opacity-40 cursor-pointer"
                        >
                          <Play className="w-4 h-4" />
                          <span>
                            {busyAction
                              ? 'Memulai...'
                              : `Mulai ${plannedMinutesInput} mnt (Bayar di Akhir)`}
                          </span>
                        </motion.button>

                        <motion.button
                          type="button"
                          whileTap={{ scale: 0.98 }}
                          disabled={busyAction}
                          onClick={() => void handleStart(selected, true)}
                          className={`w-full min-h-[44px] rounded-full text-xs font-bold inline-flex items-center justify-center gap-2 border border-[#D9A66C]/45 text-[#D9A66C] hover:bg-[#D9A66C]/15 transition-colors disabled:opacity-40 cursor-pointer ${subCls}`}
                        >
                          <CreditCard className="w-4 h-4" />
                          <span>Mulai &amp; Bayar di Awal</span>
                        </motion.button>
                      </motion.div>
                    ) : (
                      <motion.div
                        key="mode-open"
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -6 }}
                        transition={{ duration: 0.16 }}
                        className="space-y-4"
                      >
                        <div className={`rounded-2xl p-4 text-xs leading-relaxed ${subCls}`}>
                          Mode Main Bebas (waktu berjalan maju). Tarif dihitung otomatis per menit
                          saat sesi diakhiri, dengan pembulatan {outletSettings.sessionRoundUpMinutes}{' '}
                          menit dan durasi minimum {outletSettings.sessionMinimumMinutes} menit.
                        </div>

                        <motion.button
                          type="button"
                          whileTap={{ scale: 0.98 }}
                          disabled={busyAction}
                          onClick={() => void handleStart(selected, false)}
                          className="w-full min-h-[48px] rounded-full bg-[#D9A66C] hover:bg-[#E8C79F] text-[#1A100A] text-sm font-bold inline-flex items-center justify-center gap-2 shadow-lg transition-colors disabled:opacity-40 cursor-pointer"
                        >
                          <Play className="w-4 h-4" />
                          <span>
                            {busyAction ? 'Memulai...' : `Mulai Main Bebas ${selected.code}`}
                          </span>
                        </motion.button>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              ) : (
                selected.runningSession &&
                selected.runningOrder && (
                  <div className="space-y-4">
                    <div className={`rounded-2xl p-4 space-y-2 ${subCls}`}>
                      <div className="flex justify-between items-center text-xs">
                        <span className={subtleText}>Mode Sesi</span>
                        <span className="font-semibold">
                          {selected.runningSession.plannedMinutes
                            ? `Paket ${selected.runningSession.plannedMinutes} menit`
                            : 'Main Bebas'}
                        </span>
                      </div>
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
                        <span className={`text-xs ${subtleText}`}>
                          {selected.countdown ? 'Sisa Waktu' : 'Durasi Berjalan'}
                        </span>
                        <span
                          className={`text-xl font-bold tabular-nums ${
                            selected.countdown?.isExpired
                              ? isDark
                                ? 'text-rose-400'
                                : 'text-rose-700'
                              : selected.countdown?.isWarning
                                ? isDark
                                  ? 'text-amber-300'
                                  : 'text-amber-800'
                                : isDark
                                  ? 'text-felt-400'
                                  : 'text-emerald-800'
                          }`}
                        >
                          {selected.countdown
                            ? selected.countdown.isExpired
                              ? 'WAKTU HABIS'
                              : selected.countdown.label
                            : formatDuration(selected.runningSession.startedAt, nowMs)}
                        </span>
                      </div>
                      <div className={`flex justify-between items-center pt-2 border-t ${dividerCls}`}>
                        <span className={`text-xs ${subtleText}`}>
                          {selected.countdown ? 'Biaya Paket (Terkunci)' : 'Estimasi Sewa Meja'}
                        </span>
                        <span className={`text-lg font-bold tabular-nums ${accentText}`}>
                          {formatRp(selected.liveEstimate)}
                        </span>
                      </div>
                      {selected.liveBreakdown.length > 0 && (
                        <div className={`space-y-1 pt-1.5 border-t border-dashed ${dividerCls} text-[11px]`}>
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

                    {/* Prepaid status OR Extend & Pay Upfront controls for Countdown mode */}
                    {selected.runningOrder.status === 'paid' ? (
                      <div
                        className={`rounded-2xl border px-3.5 py-2.5 text-xs leading-relaxed ${
                          isDark
                            ? 'border-emerald-400/35 bg-emerald-500/15 text-emerald-200'
                            : 'border-emerald-700/30 bg-emerald-50 text-emerald-950'
                        }`}
                      >
                        <strong>Sudah Lunas di Awal.</strong> Biaya paket sudah dibayar. Akhiri
                        sesi saat tamu selesai bermain untuk mengosongkan meja.
                      </div>
                    ) : (
                      selected.countdown && (
                        <div className="space-y-2">
                          <div className="grid grid-cols-2 gap-2">
                            <button
                              type="button"
                              disabled={busyAction}
                              onClick={() => void handleExtend(selected, 30)}
                              className={`min-h-[44px] rounded-full text-xs font-bold cursor-pointer ${subCls}`}
                            >
                              +30 Menit
                            </button>
                            <button
                              type="button"
                              disabled={busyAction}
                              onClick={() => void handleExtend(selected, 60)}
                              className={`min-h-[44px] rounded-full text-xs font-bold cursor-pointer ${subCls}`}
                            >
                              +1 Jam
                            </button>
                          </div>
                          <button
                            type="button"
                            onClick={() => onPayOrder(selected.runningOrder!)}
                            className={`w-full min-h-[44px] rounded-full text-xs font-bold inline-flex items-center justify-center gap-1.5 border cursor-pointer ${subCls} ${
                              isDark
                                ? 'border-[#D9A66C]/45 text-[#D9A66C] hover:bg-[#D9A66C]/15'
                                : 'border-[#7C4A1D]/45 text-[#7C4A1D] hover:bg-[#7C4A1D]/10'
                            }`}
                          >
                            <CreditCard className="w-3.5 h-3.5" />
                            <span>Bayar di Awal Sekarang</span>
                          </button>
                        </div>
                      )
                    )}

                    {/* TBL-05: F&B items attached to the same table order (only while order is open) */}
                    {selected.runningOrder.status === 'open' && (
                      <div className={`rounded-2xl p-3.5 space-y-2 ${subCls}`}>
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold">Pesanan F&amp;B Meja Ini</span>
                          <button
                            type="button"
                            onClick={() => onAddFnbToOrder(selected.runningOrder!)}
                            className={`min-h-[44px] inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-bold cursor-pointer ${
                              isDark
                                ? 'bg-[#D9A66C]/20 text-[#D9A66C] hover:bg-[#D9A66C]/30'
                                : 'bg-[#7C4A1D]/15 text-[#7C4A1D] hover:bg-[#7C4A1D]/25'
                            }`}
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
                    )}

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
                            className={`flex-1 min-h-[44px] rounded-full px-3.5 text-xs font-semibold outline-none ${subCls}`}
                          >
                            {availableTargets.map((at) => (
                              <option
                                key={at.id}
                                value={at.id}
                                className={
                                  isDark ? 'bg-[#18100C] text-[#F5ECE2]' : 'bg-white text-[#1E130D]'
                                }
                              >
                                {at.code} ({at.type === 'vip' ? 'VIP' : 'Reguler'})
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            disabled={busyAction}
                            onClick={() => void handleMove(selected)}
                            className={`min-h-[44px] px-4 rounded-full text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer ${subCls}`}
                          >
                            <ArrowRightLeft className={`w-3.5 h-3.5 ${accentText}`} />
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
                          : selected.runningOrder.status === 'paid'
                            ? 'Akhiri Sesi & Kosongkan Meja'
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

      <ManagerPinModal
        open={pendingTierMove !== null}
        title="Persetujuan Pindah Meja Lintas Tipe"
        description={
          pendingTierMove
            ? `Pindah sesi Paket Jam dari ${pendingTierMove.fromTable.code} (${pendingTierMove.fromTable.type === 'vip' ? 'VIP' : 'Reguler'}) ke ${pendingTierMove.toTable.code} (${pendingTierMove.toTable.type === 'vip' ? 'VIP' : 'Reguler'}) memerlukan PIN Manajer atau Pemilik.`
            : ''
        }
        requiredPermission="pos:discount_over_limit"
        users={users}
        theme={theme}
        onCancel={() => setPendingTierMove(null)}
        onApprove={(approver) => {
          if (!pendingTierMove) return;
          const { fromTable, toTable } = pendingTierMove;
          setPendingTierMove(null);
          void executeMove(fromTable, toTable, approver);
        }}
      />
    </div>
  );
}
