import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useMotionValue, useSpring } from 'motion/react';
import {
  ArrowRight,
  Bell,
  Calendar,
  Check,
  CheckCircle2,
  ChefHat,
  ChevronLeft,
  ChevronRight,
  Download,
  Flame,
  PackageOpen,
  ShieldAlert,
  Timer,
  TrendingDown,
  TrendingUp,
  X,
  Zap,
} from 'lucide-react';
import {
  api,
  formatRp,
  type ApiActivityLog,
  type ApiIngredient,
  type ApiMenuItem,
  type ApiPlayTable,
  type ApiReportSummary,
  type ApiSalesTrendPoint,
  type ApiShiftSummary,
} from '../lib/api.js';
import { useRealtimeRefresh } from '../lib/useRealtimeEvents.js';
import type { AdminScreenId } from '../components/AdminShell.js';
import { FeedbackBanner } from '../components/FeedbackBanner.js';
import { formatActivitySummary } from '../lib/activityFormatter.js';

interface A2DashboardProps {
  menus: ApiMenuItem[];
  ingredients: ApiIngredient[];
  onEditRecipe: (menuId: string) => void;
  onQuickPurchase?: (ingredientId: string) => void;
  onNavigate: (screen: AdminScreenId) => void;
}

const EASE_RISE = [0.2, 0.8, 0.2, 1] as const;
const SPRING_SNAPPY = { type: 'spring' as const, visualDuration: 0.24, bounce: 0.08 };

const PAYMENT_METHOD_LABELS: Record<string, string> = {
  cash: 'Tunai',
  qris: 'QRIS',
  debit: 'Kartu Debit',
  transfer: 'Transfer Bank',
};

const SHIFT_AVATAR_STYLES = [
  { bg: '#e3bd8f', fg: '#2e1f17' },
  { bg: '#c9864a', fg: '#fbf1e6' },
  { bg: '#a0673f', fg: '#fbf1e6' },
  { bg: '#4a3122', fg: '#f3e2cc' },
];

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'ST';
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ''}${parts[parts.length - 1]![0] ?? ''}`.toUpperCase();
}

const LOG_TABS: Array<{
  id: 'all' | 'order.void' | 'stock' | 'table' | 'shift';
  label: string;
}> = [
  { id: 'all', label: 'Semua' },
  { id: 'order.void', label: 'Pembatalan' },
  { id: 'stock', label: 'Stok' },
  { id: 'table', label: 'Meja' },
  { id: 'shift', label: 'Shift' },
];

const DAY_NAMES_ID = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
const MONTH_NAMES_ID = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

function formatNumber(n: number): string {
  return new Intl.NumberFormat('id-ID').format(Math.round(n));
}

function getTodayOpDayKey(): string {
  // Operational day starts at 06:00 WITA (+8h - 6h = +2h from UTC)
  const shifted = new Date(Date.now() + 2 * 60 * 60 * 1000);
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const d = String(shifted.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function addDaysKey(key: string, delta: number): string {
  const [y = 2026, m = 1, d = 1] = key.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + delta));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

function getMenuPhoto(menu: ApiMenuItem): string {
  if (menu.imageUrl && menu.imageUrl.trim().length > 0) {
    return menu.imageUrl.trim();
  }
  const lower = menu.name.toLowerCase();
  if (lower.includes('matcha')) return '/images/v2/hero-matcha-cloud.webp';
  if (lower.includes('cold brew') || lower.includes('tonic')) return '/images/drink-coldbrew-tonic.webp';
  if (lower.includes('palm') || lower.includes('gula aren') || lower.includes('es kopi')) {
    return '/images/v2/hero-iced-palm-latte.webp';
  }
  if (lower.includes('latte') || lower.includes('cappuccino') || lower.includes('espresso')) {
    return '/images/v2/hero-hot-rosetta-latte.webp';
  }
  if (lower.includes('tiramisu') || lower.includes('brownie') || lower.includes('cake')) {
    return '/images/food-tiramisu.webp';
  }
  if (
    menu.category.toLowerCase().includes('makan') ||
    menu.category.toLowerCase().includes('cemil') ||
    lower.includes('platter') ||
    lower.includes('fries') ||
    lower.includes('nasi')
  ) {
    return '/images/food-truffle-platter.webp';
  }
  return '/images/drink-velvet-latte.webp';
}

function formatLogTitle(log: ApiActivityLog): string {
  return formatActivitySummary(log);
}

function formatTimeShort(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString('id-ID', {
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

const AnimatedRupiah: React.FC<{ value: number; className?: string }> = ({
  value,
  className = '',
}) => {
  const ref = useRef<HTMLSpanElement>(null);
  const mv = useMotionValue(value);
  const spring = useSpring(mv, { stiffness: 320, damping: 32, mass: 0.6 });

  useEffect(() => {
    mv.set(value);
  }, [value, mv]);

  useEffect(() => {
    if (ref.current) {
      ref.current.textContent = formatRp(Math.round(spring.get()));
    }
    const unsub = spring.on('change', (latest) => {
      if (ref.current) {
        ref.current.textContent = formatRp(Math.round(latest));
      }
    });
    return () => unsub();
  }, [spring]);

  return (
    <span ref={ref} className={`tabular-nums ${className}`}>
      {formatRp(value)}
    </span>
  );
};

export const A2Dashboard: React.FC<A2DashboardProps> = ({
  menus,
  ingredients,
  onEditRecipe,
  onQuickPurchase,
  onNavigate,
}) => {
  const todayKey = useMemo(() => getTodayOpDayKey(), []);
  const [selectedDateKey, setSelectedDateKey] = useState<string>(todayKey);
  const [weekOffset, setWeekOffset] = useState<number>(0);
  const [trendRange, setTrendRange] = useState<'7d' | '14d'>('7d');
  const [impactMode, setImpactMode] = useState<'omzet' | 'order'>('omzet');
  const [logFilter, setLogFilter] = useState<'all' | 'order.void' | 'stock' | 'table' | 'shift'>(
    'all'
  );
  const [exportFeedback, setExportFeedback] = useState<{
    tone: 'success' | 'error';
    text: string;
  } | null>(null);
  const [alertIdx, setAlertIdx] = useState<number>(0);

  const [summary, setSummary] = useState<ApiReportSummary | null>(null);
  const [trendSeries, setTrendSeries] = useState<ApiSalesTrendPoint[]>([]);
  const [tables, setTables] = useState<ApiPlayTable[]>([]);
  const [logs, setLogs] = useState<ApiActivityLog[]>([]);
  const [recentShifts, setRecentShifts] = useState<ApiShiftSummary[]>([]);
  const [autoSnappedFromToday, setAutoSnappedFromToday] = useState(false);
  const [topMenus, setTopMenus] = useState<
    Array<{ menuItemId: string; name: string; qty: number; revenue: number; marginPct: number }>
  >([]);
  const [menuCarouselMode, setMenuCarouselMode] = useState<'bestseller' | 'margin'>('bestseller');
  const didAutoSnapRef = useRef(false);

  const loadDashboard = useCallback(async () => {
    const trendFrom = addDaysKey(selectedDateKey, trendRange === '7d' ? -6 : -13);
    try {
      const [sumRes, trendRes, tblRes, logRes, menuReportRes, shiftsRes] = await Promise.all([
        api.getReportSummary(selectedDateKey, selectedDateKey),
        api.getReportSalesTrend(trendFrom, selectedDateKey, 'day'),
        api.getLiveTables(),
        api.getActivityLogs({ limit: 25 }),
        api.getReportMenu(selectedDateKey, selectedDateKey),
        api.getReportShifts(6).catch(() => ({ shifts: [] as ApiShiftSummary[] })),
      ]);
      // If today has 0 orders on initial load (e.g. demo seeded up to latest date), snap to latest order date
      if (!didAutoSnapRef.current && sumRes.orderCount === 0) {
        didAutoSnapRef.current = true;
        const latest = await api.getOrders({ status: 'paid', limit: 1 });
        const latestCreated = latest.orders[0]?.createdAt;
        if (latestCreated) {
          const shifted = new Date(new Date(latestCreated).getTime() + 2 * 60 * 60 * 1000);
          const latestKey = `${shifted.getUTCFullYear()}-${String(shifted.getUTCMonth() + 1).padStart(2, '0')}-${String(shifted.getUTCDate()).padStart(2, '0')}`;
          if (latestKey !== selectedDateKey) {
            setAutoSnappedFromToday(true);
            setSelectedDateKey(latestKey);
            return;
          }
        }
      }
      didAutoSnapRef.current = true;
      setSummary(sumRes);
      setTrendSeries(trendRes.series);
      setTables(tblRes.tables);
      setLogs(logRes.logs);
      setTopMenus(menuReportRes.items.slice(0, 6));
      setRecentShifts(shiftsRes.shifts);
    } catch {
      // Errors surface gracefully via existing state
    }
  }, [selectedDateKey, trendRange]);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  // Auto-refresh on shared realtime SSE events (1 EventSource per browser tab)
  useRealtimeRefresh(['table.updated', 'order.updated', 'master.changed'], loadDashboard, true);

  const isViewingToday = selectedDateKey === todayKey;

  const shiftTeamLive = useMemo(() => {
    const openShifts = recentShifts.filter((s) => s.closedAt === null);
    const source = openShifts.length > 0 ? openShifts : recentShifts.slice(0, 4);
    const seen = new Set<string>();
    const list: Array<{ id: string; name: string; status: string; initials: string; bg: string; fg: string }> = [];
    for (const sh of source) {
      if (seen.has(sh.cashierName)) continue;
      seen.add(sh.cashierName);
      const style = SHIFT_AVATAR_STYLES[list.length % SHIFT_AVATAR_STYLES.length]!;
      list.push({
        id: sh.id,
        name: sh.cashierName,
        status: sh.closedAt === null ? `Shift Aktif · ${sh.deviceName}` : `Shift Terakhir · ${sh.deviceName}`,
        initials: getInitials(sh.cashierName),
        bg: style.bg,
        fg: style.fg,
      });
      if (list.length >= 4) break;
    }
    return list;
  }, [recentShifts]);

  // Stable 7-day calendar anchored to todayKey + weekOffset*7 so clicking any date never skips or jumps
  const calendarDays = useMemo(() => {
    const anchor = addDaysKey(todayKey, weekOffset * 7);
    return Array.from({ length: 7 }, (_, idx) => {
      const key = addDaysKey(anchor, idx - 6);
      const [y = 2026, m = 1, d = 1] = key.split('-').map(Number);
      const dt = new Date(Date.UTC(y, m - 1, d));
      return {
        key,
        day: DAY_NAMES_ID[dt.getUTCDay()] ?? 'Sen',
        date: d,
        monthLabel: `${MONTH_NAMES_ID[m - 1] ?? 'Desember'}, ${y}`,
      };
    });
  }, [todayKey, weekOffset]);

  const todayTotal = summary?.revenue ?? 0;
  const prevTotal = summary?.previousPeriod.revenue ?? 0;
  const todayOrders = summary?.orderCount ?? 0;
  const prevOrders = summary?.previousPeriod.orderCount ?? 0;
  const growthPct =
    summary?.comparison.revenueDeltaPct !== null && summary?.comparison.revenueDeltaPct !== undefined
      ? Math.round(summary.comparison.revenueDeltaPct)
      : 0;
  const orderGrowthPct =
    summary?.comparison.orderCountDeltaPct !== null &&
    summary?.comparison.orderCountDeltaPct !== undefined
      ? Math.round(summary.comparison.orderCountDeltaPct)
      : 0;

  const fnbToday = summary?.fnbRevenue ?? 0;
  const tableToday = summary?.tableRevenue ?? 0;
  const hasSplitRevenue = fnbToday + tableToday > 0;
  const splitDenom = Math.max(1, fnbToday + tableToday);
  const fnbSharePct = hasSplitRevenue ? Math.round((fnbToday / splitDenom) * 100) : 0;
  const tableSharePct = hasSplitRevenue ? 100 - fnbSharePct : 0;

  const rangeTotals = useMemo(() => {
    const fnb = trendSeries.reduce((s, d) => s + d.fnbRevenue, 0);
    const table = trendSeries.reduce((s, d) => s + d.tableRevenue, 0);
    const total = trendSeries.reduce((s, d) => s + d.revenue, 0);
    const orders = trendSeries.reduce((s, d) => s + d.orderCount, 0);
    return { fnb, table, total, orders };
  }, [trendSeries]);

  const maxDayTotal = Math.max(1, ...trendSeries.map((d) => d.revenue));
  const runningTablesCount = tables.filter((t) => t.status === 'occupied').length;
  const lowStockIngredients = useMemo(
    () => ingredients.filter((ing) => ing.isLowStock || ing.balance <= ing.minStock),
    [ingredients]
  );

  const menuAnalytics = useMemo(
    () => [...menus].sort((a, b) => a.marginPercent - b.marginPercent),
    [menus]
  );
  const lowestMarginMenu = menuAnalytics[0];
  const healthyMarginCount = menuAnalytics.filter((m) => m.marginPercent >= 65).length;
  const thinMarginCount = menuAnalytics.filter((m) => m.marginPercent < 55).length;

  const rotatingAlerts = useMemo(() => {
    const stockItems: Array<{ id: string; title: string; sub: string; ingredientId?: string }> =
      lowStockIngredients.map((ing) => ({
        id: `stk-${ing.id}`,
        title: `Stok ${ing.name} menipis`,
        sub: `Sisa ${formatNumber(ing.balance)} ${ing.baseUnit} · Min ${formatNumber(ing.minStock)} ${ing.baseUnit}`,
        ingredientId: ing.id,
      }));
    const logItems: Array<{ id: string; title: string; sub: string; ingredientId?: string }> = logs
      .slice(0, 3)
      .map((l) => ({
        id: `log-${l.id}`,
        title: formatLogTitle(l),
        sub: `${l.userName} · ${formatTimeShort(l.createdAt)}`,
      }));
    const combined = [...stockItems, ...logItems];
    if (combined.length === 0) {
      return [
        {
          id: 'all-clear',
          title: 'Semua stok & operasional aman',
          sub: 'Tidak ada peringatan kritis saat ini',
          ingredientId: undefined,
        },
      ];
    }
    return combined;
  }, [lowStockIngredients, logs]);

  useEffect(() => {
    if (rotatingAlerts.length <= 1) return;
    const timer = window.setInterval(() => {
      setAlertIdx((prev) => (prev + 1) % rotatingAlerts.length);
    }, 6000);
    return () => window.clearInterval(timer);
  }, [rotatingAlerts.length]);

  const currentAlert = rotatingAlerts[alertIdx % Math.max(1, rotatingAlerts.length)];

  const filteredLogs = useMemo(
    () =>
      logs.filter((l) => {
        if (logFilter === 'all') return true;
        return l.action.toLowerCase().startsWith(logFilter);
      }),
    [logs, logFilter]
  );

  const handleExportCsv = async () => {
    try {
      await api.downloadCsv(
        `/api/v1/reports/summary?from=${selectedDateKey}&to=${selectedDateKey}&format=csv`,
        `ringkasan-${selectedDateKey}.csv`
      );
      setExportFeedback({
        tone: 'success',
        text: `Laporan CSV ${selectedDateKey} berhasil diunduh.`,
      });
      window.setTimeout(() => setExportFeedback(null), 2800);
    } catch {
      setExportFeedback({
        tone: 'error',
        text: 'Gagal mengunduh laporan CSV. Periksa koneksi lalu coba lagi.',
      });
    }
  };

  const pillMax =
    impactMode === 'omzet'
      ? Math.max(1, prevTotal, todayTotal)
      : Math.max(1, prevOrders, todayOrders);

  const pillBars =
    impactMode === 'omzet'
      ? [
          {
            label: 'Minggu Lalu',
            valueText: formatRp(prevTotal),
            h: prevTotal > 0 ? Math.max(20, Math.round((prevTotal / pillMax) * 100)) : 8,
            highlight: false,
          },
          {
            label: isViewingToday ? 'Hari Ini' : 'Tanggal Ini',
            valueText: formatRp(todayTotal),
            h: todayTotal > 0 ? Math.max(24, Math.round((todayTotal / pillMax) * 100)) : 8,
            highlight: true,
            tag: `${growthPct >= 0 ? '+' : ''}${growthPct}%`,
            isNegative: growthPct < 0,
          },
        ]
      : [
          {
            label: 'Minggu Lalu',
            valueText: `${formatNumber(prevOrders)} ord`,
            h: prevOrders > 0 ? Math.max(20, Math.round((prevOrders / pillMax) * 100)) : 8,
            highlight: false,
          },
          {
            label: isViewingToday ? 'Hari Ini' : 'Tanggal Ini',
            valueText: `${formatNumber(todayOrders)} ord`,
            h: todayOrders > 0 ? Math.max(24, Math.round((todayOrders / pillMax) * 100)) : 8,
            highlight: true,
            tag: `${orderGrowthPct >= 0 ? '+' : ''}${orderGrowthPct}%`,
            isNegative: orderGrowthPct < 0,
          },
        ];

  const activeMonthHeader =
    calendarDays[calendarDays.length - 1]?.monthLabel ?? 'Desember, 2026';

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_340px] gap-[18px] items-start">
        <div className="grid grid-cols-12 gap-3.5">
          {/* Hero Banner */}
          <motion.section
            initial={{ opacity: 0, y: 20, scale: 0.98, filter: 'blur(6px)' }}
            animate={{ opacity: 1, y: 0, scale: 1, filter: 'blur(0px)' }}
            transition={{ duration: 0.6, delay: 0.04, ease: EASE_RISE }}
            className="admin-hero col-span-12 relative overflow-hidden p-5 sm:px-6 sm:py-5 flex flex-col md:flex-row justify-between gap-4"
          >
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -right-14 -top-20 w-64 h-64 rounded-full"
              style={{
                background: 'radial-gradient(circle, rgba(227,189,143,0.22), transparent 70%)',
              }}
            />
            <div className="relative z-10 space-y-1.5">
              <div className="text-[11px] uppercase tracking-[0.14em] text-[#e3bd8f]/85 font-semibold">
                Dashboard Pemilik · {selectedDateKey} (06.00 WITA)
              </div>
              <h1 className="text-[clamp(22px,2.3vw,30px)] font-medium tracking-[-0.02em] leading-[1.12] text-[#fbf1e6]">
                Operasional outlet selalu{' '}
                <em className="font-display italic font-normal text-[#f0cfa6] text-[1.18em]">
                  terkendali
                </em>{' '}
                {isViewingToday ? 'hari ini' : `pada ${selectedDateKey}`}
              </h1>
              <p className="text-xs text-[#faecdc]/65 max-w-md leading-relaxed">
                Pantau omzet F&amp;B dan {tables.length || 8} meja biliar, catatan aktivitas kasir,
                serta kalkulasi margin modal sajian secara langsung.
              </p>
            </div>

            <div className="relative z-10 flex flex-col items-start md:items-end justify-between gap-3 shrink-0">
              <div className="flex items-center gap-2">
                <span className="text-xs text-[#faecdc]/65 mr-1">
                  {recentShifts.some((s) => s.closedAt === null) ? 'Shift Aktif' : 'Shift Terakhir'}
                </span>
                {shiftTeamLive.length > 0 ? (
                  <div className="flex items-center">
                    {shiftTeamLive.map((m, i) => (
                      <motion.span
                        key={m.id}
                        initial={{ scale: 0 }}
                        animate={{ scale: 1 }}
                        transition={{
                          delay: 0.25 + i * 0.07,
                          type: 'spring',
                          stiffness: 360,
                          damping: 22,
                        }}
                        title={`${m.name} (${m.status})`}
                        className="w-8 h-8 rounded-full border-2 border-[#2e1f17] -ml-2 first:ml-0 grid place-items-center text-[11px] font-bold"
                        style={{ background: m.bg, color: m.fg }}
                      >
                        {m.initials}
                      </motion.span>
                    ))}
                  </div>
                ) : (
                  <span className="text-xs font-medium text-[#faecdc]/80">Belum ada shift</span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => onEditRecipe(lowestMarginMenu?.id ?? menus[0]?.id ?? '')}
                  className="min-h-[38px] px-4 rounded-full text-xs font-semibold text-[#3b1a08] inline-flex items-center gap-1.5 shadow-[0_8px_20px_-8px_rgba(201,134,74,0.85)] hover:-translate-y-0.5 active:scale-95 transition-transform cursor-pointer"
                  style={{ background: 'linear-gradient(180deg, #e0a96d, #c9864a)' }}
                >
                  <ChefHat className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Buka Editor HPP</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleExportCsv()}
                  className="min-h-[38px] px-3.5 rounded-full text-xs font-medium text-[#faecdc]/85 border border-white/15 hover:bg-white/10 inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 text-[#e3bd8f]" aria-hidden="true" />
                  <span>Ekspor CSV</span>
                </button>
              </div>
            </div>
          </motion.section>

          {!isViewingToday && (
            <div className="col-span-12">
              <FeedbackBanner
                tone="warning"
                message={
                  autoSnappedFromToday
                    ? `Belum ada transaksi pada hari operasional hari ini (${todayKey}). Menampilkan data transaksi terakhir (${selectedDateKey}).`
                    : `Anda sedang melihat data tanggal ${selectedDateKey} (bukan hari ini).`
                }
                onDismiss={() => {
                  setAutoSnappedFromToday(false);
                  setWeekOffset(0);
                  setSelectedDateKey(todayKey);
                }}
              />
            </div>
          )}

          <AnimatePresence>
            {exportFeedback && (
              <motion.div
                initial={{ opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                className="col-span-12"
              >
                <FeedbackBanner
                  tone={exportFeedback.tone}
                  message={exportFeedback.text}
                  onDismiss={() => setExportFeedback(null)}
                />
              </motion.div>
            )}
          </AnimatePresence>

          {/* Lantai Biliar */}
          <motion.section
            initial={{ opacity: 0, y: 20, scale: 0.98, filter: 'blur(6px)' }}
            animate={{ opacity: 1, y: 0, scale: 1, filter: 'blur(0px)' }}
            transition={{ duration: 0.6, delay: 0.1, ease: EASE_RISE }}
            className="admin-card admin-card-hov col-span-12 md:col-span-5 p-4 flex flex-col justify-between min-h-[214px]"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h2 className="text-[16px] font-semibold tracking-[-0.01em] text-[#2a1d15]">
                  Lantai Biliar
                </h2>
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-0.5 rounded-full bg-[#a0673f]/14 text-[#7a4a2b] tabular-nums">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#a0673f]" />
                  {runningTablesCount}/{tables.length || 8} aktif
                </span>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('A8')}
                aria-label="Kelola meja dan tarif A8"
                className="w-8 h-8 rounded-full grid place-items-center text-[#2a1d15] hover:bg-[#2a1d15]/8 transition-colors cursor-pointer"
              >
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className="grid grid-cols-4 gap-2 mt-3">
              {tables.slice(0, 8).map((tb, idx) => {
                const isRunning = tb.status === 'occupied';
                return (
                  <motion.button
                    key={tb.id}
                    type="button"
                    initial={{ scale: 0.8, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    transition={{
                      delay: 0.25 + idx * 0.04,
                      type: 'spring',
                      stiffness: 320,
                      damping: 24,
                    }}
                    onClick={() => onNavigate('A8')}
                    className={`relative rounded-2xl py-2.5 px-1.5 text-center border transition-transform hover:-translate-y-0.5 cursor-pointer ${
                      isRunning
                        ? 'bg-[#2e1f17] text-[#fbf1e6] border-[#2e1f17] shadow-sm'
                        : 'bg-[#2a1d15]/[0.04] text-[#2a1d15] border-[#2a1d15]/8 hover:border-[#a0673f]/40'
                    }`}
                  >
                    <span
                      className={`absolute top-1.5 right-1.5 w-2 h-2 rounded-full ${
                        isRunning ? 'bg-[#e3bd8f]' : 'bg-[#5EB585]'
                      }`}
                    />
                    <div className="font-display font-semibold text-lg leading-none">{tb.code}</div>
                    <div
                      className={`text-[10px] mt-1 font-medium ${
                        isRunning ? 'text-[#e3bd8f]' : 'text-[#5e4d41]'
                      }`}
                    >
                      {isRunning ? 'Main' : 'Siap'}
                    </div>
                  </motion.button>
                );
              })}
            </div>
          </motion.section>

          {/* Omzet Hari Ini */}
          <motion.section
            initial={{ opacity: 0, y: 20, scale: 0.98, filter: 'blur(6px)' }}
            animate={{ opacity: 1, y: 0, scale: 1, filter: 'blur(0px)' }}
            transition={{ duration: 0.6, delay: 0.16, ease: EASE_RISE }}
            className="admin-card admin-card-hov col-span-12 sm:col-span-7 md:col-span-4 p-4 flex flex-col justify-between min-h-[214px]"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#635347]">
                {isViewingToday ? 'Omzet Hari Ini' : `Omzet (${selectedDateKey})`}
              </span>
              <span
                className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full tabular-nums ${
                  growthPct < 0
                    ? 'bg-rose-600/12 text-rose-700'
                    : 'bg-[#163B28]/12 text-[#163B28]'
                }`}
              >
                {growthPct < 0 ? (
                  <TrendingDown className="w-3 h-3" aria-hidden="true" />
                ) : (
                  <TrendingUp className="w-3 h-3" aria-hidden="true" />
                )}
                {growthPct >= 0 ? '+' : ''}
                {growthPct}%
              </span>
            </div>

            <div className="my-2">
              <AnimatedRupiah
                value={todayTotal}
                className="text-[clamp(24px,2.2vw,30px)] font-semibold tracking-[-0.03em] text-[#2a1d15] tabular-nums block leading-tight"
              />
              <span className="text-[11px] text-[#5e4d41] tabular-nums">
                {todayOrders} transaksi · rata-rata {formatRp(summary?.avgOrderValue ?? 0)}
              </span>
            </div>

            <div>
              {hasSplitRevenue ? (
                <div className="flex gap-1.5 items-end">
                  <div style={{ flex: Math.max(12, fnbSharePct) }} className="space-y-1">
                    <span className="block text-[10.5px] text-[#635347] border-l border-[#2a1d15]/12 pl-1.5 truncate tabular-nums">
                      F&amp;B
                    </span>
                    <motion.div
                      initial={{ scaleX: 0 }}
                      animate={{ scaleX: 1 }}
                      transition={{ duration: 0.95, delay: 0.3, ease: EASE_RISE }}
                      className="h-2.5 rounded-full origin-left"
                      style={{ background: 'linear-gradient(90deg, #a0673f, #7a4a2b)' }}
                    />
                  </div>
                  <div style={{ flex: Math.max(12, tableSharePct) }} className="space-y-1">
                    <span className="block text-[10.5px] text-[#635347] border-l border-[#2a1d15]/12 pl-1.5 truncate tabular-nums">
                      Biliar
                    </span>
                    <motion.div
                      initial={{ scaleX: 0 }}
                      animate={{ scaleX: 1 }}
                      transition={{ duration: 0.95, delay: 0.42, ease: EASE_RISE }}
                      className="h-2.5 rounded-full origin-left bg-[#e3bd8f]"
                    />
                  </div>
                </div>
              ) : (
                <div className="h-2.5 rounded-full bg-[#2a1d15]/10" />
              )}
              <div className="flex justify-between mt-2 text-[11px] font-medium text-[#2a1d15] tabular-nums">
                <span className="inline-flex items-center gap-1.5">
                  <i className="w-1.5 h-1.5 rounded-full bg-[#a0673f]" />
                  F&amp;B {fnbSharePct}%
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <i className="w-1.5 h-1.5 rounded-full bg-[#e3bd8f]" />
                  Biliar {tableSharePct}%
                </span>
              </div>
            </div>
          </motion.section>

          {/* Pill Comparison */}
          <motion.section
            initial={{ opacity: 0, y: 20, scale: 0.98, filter: 'blur(6px)' }}
            animate={{ opacity: 1, y: 0, scale: 1, filter: 'blur(0px)' }}
            transition={{ duration: 0.6, delay: 0.22, ease: EASE_RISE }}
            className="admin-card admin-card-hov col-span-12 sm:col-span-5 md:col-span-3 p-3.5 flex flex-col justify-between min-h-[214px]"
          >
            <div className="flex items-center gap-3 text-xs font-semibold">
              <button
                type="button"
                onClick={() => setImpactMode('omzet')}
                className={`transition-colors cursor-pointer ${
                  impactMode === 'omzet' ? 'text-[#2a1d15]' : 'text-[#5e4d41] hover:text-[#2a1d15]'
                }`}
              >
                Omzet
              </button>
              <button
                type="button"
                onClick={() => setImpactMode('order')}
                className={`transition-colors cursor-pointer ${
                  impactMode === 'order' ? 'text-[#2a1d15]' : 'text-[#5e4d41] hover:text-[#2a1d15]'
                }`}
              >
                Order
              </button>
            </div>

            <div className="flex-1 flex items-end justify-center gap-5 pt-7 pb-1">
              {pillBars.map((bar) => (
                <div key={bar.label} className="flex flex-col items-center gap-1.5 min-w-0">
                  <div className="relative h-[96px] flex items-end">
                    <motion.div
                      initial={{ height: 0 }}
                      animate={{ height: `${bar.h}%` }}
                      transition={{ duration: 0.75, ease: EASE_RISE }}
                      className={`relative w-10 rounded-full ${
                        bar.highlight
                          ? 'shadow-[inset_0_0_0_1px_rgba(255,255,255,0.3),0_10px_20px_-10px_rgba(160,103,63,0.8)]'
                          : ''
                      }`}
                      style={{
                        background: bar.highlight
                          ? 'linear-gradient(180deg, #e3bd8f, #a0673f 70%, #7a4a2b)'
                          : 'linear-gradient(180deg, #f2e3d2, #e6cdb2)',
                      }}
                    >
                      {bar.tag && (
                        <span
                          className={`absolute left-1/2 -translate-x-1/2 -top-6 text-[10.5px] font-semibold px-2 py-0.5 rounded-full whitespace-nowrap tabular-nums ${
                            bar.isNegative
                              ? 'bg-rose-700 text-white'
                              : 'bg-[#163B28] text-[#fbf1e6]'
                          }`}
                        >
                          {bar.tag}
                        </span>
                      )}
                    </motion.div>
                  </div>
                  <div className="text-center leading-tight">
                    <div className="text-[10px] font-semibold text-[#2a1d15] tabular-nums truncate max-w-[92px]">
                      {bar.valueText}
                    </div>
                    <div className="text-[10px] text-[#5e4d41]">{bar.label}</div>
                  </div>
                </div>
              ))}
            </div>
            <div className="text-[10.5px] text-center text-[#5e4d41]">vs hari sama minggu lalu</div>
          </motion.section>

          {/* Statistik Pendapatan + 44 Ticks */}
          <motion.section
            initial={{ opacity: 0, y: 20, scale: 0.98, filter: 'blur(6px)' }}
            animate={{ opacity: 1, y: 0, scale: 1, filter: 'blur(0px)' }}
            transition={{ duration: 0.6, delay: 0.28, ease: EASE_RISE }}
            className="admin-card admin-card-hov col-span-12 lg:col-span-7 p-4 sm:p-5 space-y-4"
          >
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2">
                <h2 className="text-[17px] font-semibold tracking-[-0.01em] text-[#2a1d15]">
                  Statistik Pendapatan
                </h2>
                <button
                  type="button"
                  onClick={() => onNavigate('A9')}
                  className="text-[11px] font-semibold text-[#a0673f] hover:underline cursor-pointer"
                >
                  Detail Laporan
                </button>
              </div>
              <div className="inline-flex bg-[#2a1d15]/[0.06] rounded-full p-1">
                {(['7d', '14d'] as const).map((r) => {
                  const active = trendRange === r;
                  return (
                    <button
                      key={r}
                      type="button"
                      onClick={() => setTrendRange(r)}
                      className={`relative px-3 py-1 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                        active ? 'text-[#fbf1e6]' : 'text-[#5e4d41] hover:text-[#2a1d15]'
                      }`}
                    >
                      {active && (
                        <motion.span
                          layoutId="a2-range-pill"
                          transition={SPRING_SNAPPY}
                          className="absolute inset-0 rounded-full bg-[#2e1f17]"
                        />
                      )}
                      <span className="relative z-10">{r === '7d' ? '7 Hari' : '14 Hari'}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-wrap items-baseline gap-3 tabular-nums">
              <AnimatedRupiah
                value={rangeTotals.total}
                className="text-[clamp(24px,2.4vw,32px)] font-semibold tracking-[-0.02em] text-[#2a1d15] leading-none"
              />
              <span className="h-6 w-px bg-[#2a1d15]/10 self-center" aria-hidden="true" />
              <span className="text-xl font-semibold text-[#7a4a2b]">
                {formatNumber(rangeTotals.orders)}
              </span>
              <span className="text-xs text-[#5e4d41]">transaksi selesai</span>
            </div>

            {/* Real Operational KPIs from /reports/summary (Laba Kotor, Margin, Void, Metode Bayar) */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div className="rounded-2xl bg-[#163B28]/[0.07] border border-[#163B28]/15 px-3.5 py-2.5">
                <div className="text-[11px] font-medium text-[#5e4d41]">
                  Laba Kotor ({selectedDateKey})
                </div>
                <div className="mt-0.5 flex items-baseline justify-between gap-2 tabular-nums">
                  <span className="text-base font-bold text-[#163B28]">
                    {formatRp(summary?.grossProfit ?? 0)}
                  </span>
                  <span className="text-[11px] font-semibold text-[#163B28]">
                    Margin {(summary?.grossMarginPct ?? 0).toFixed(1)}%
                  </span>
                </div>
              </div>

              <div className="rounded-2xl bg-rose-600/[0.06] border border-rose-600/15 px-3.5 py-2.5">
                <div className="text-[11px] font-medium text-[#5e4d41]">Pembatalan (Void)</div>
                <div className="mt-0.5 flex items-baseline justify-between gap-2 tabular-nums">
                  <span className="text-base font-bold text-rose-800">
                    {summary?.voidCount ?? 0} pesanan
                  </span>
                  <span className="text-[11px] font-semibold text-rose-700">
                    {formatRp(summary?.voidAmount ?? 0)}
                  </span>
                </div>
              </div>

              <div className="rounded-2xl bg-[#2a1d15]/[0.04] border border-[#2a1d15]/10 px-3.5 py-2.5">
                <div className="text-[11px] font-medium text-[#5e4d41]">Metode Bayar Utama</div>
                {summary?.paymentBreakdown && summary.paymentBreakdown.length > 0 ? (
                  <div className="mt-1 flex flex-wrap gap-1">
                    {summary.paymentBreakdown.slice(0, 3).map((pm) => (
                      <span
                        key={pm.method}
                        className="rounded-full bg-white/90 border border-[#2a1d15]/10 px-2 py-0.5 text-[10px] font-semibold text-[#2a1d15] tabular-nums"
                      >
                        {PAYMENT_METHOD_LABELS[pm.method] ?? pm.method}: {formatRp(pm.amount)}
                      </span>
                    ))}
                  </div>
                ) : (
                  <div className="mt-0.5 text-xs text-[#5e4d41]">Belum ada pembayaran</div>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div className="rounded-2xl bg-[#2a1d15]/[0.035] p-3.5 flex flex-col justify-between">
                <div className="flex items-center justify-between text-xs text-[#5e4d41] mb-2">
                  <span>Tren Harian ({trendRange === '7d' ? '7H' : '14H'})</span>
                  <span className="font-semibold text-[#2a1d15] tabular-nums">
                    Puncak {formatRp(maxDayTotal)}
                  </span>
                </div>
                <div className="h-16 flex items-end gap-1">
                  {trendSeries.map((d) => {
                    const pct = Math.max(12, Math.round((d.revenue / maxDayTotal) * 100));
                    return (
                      <div
                        key={d.bucket}
                        title={`${d.bucket}: ${formatRp(d.revenue)}`}
                        className="flex-1 h-full flex items-end"
                      >
                        <motion.div
                          initial={{ height: 0 }}
                          animate={{ height: `${pct}%` }}
                          transition={{ duration: 0.75, ease: EASE_RISE }}
                          className="w-full rounded-t-md"
                          style={{ background: 'linear-gradient(180deg, #c9864a, #7a4a2b)' }}
                        />
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="rounded-2xl bg-[#2a1d15]/[0.035] p-3.5 flex flex-col justify-between gap-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs text-[#5e4d41]">Total F&amp;B</span>
                  <span className="text-sm font-semibold text-[#2a1d15] tabular-nums">
                    {formatRp(rangeTotals.fnb)}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-xs text-[#5e4d41]">Total Meja Biliar</span>
                  <span className="text-sm font-semibold text-[#7a4a2b] tabular-nums">
                    {formatRp(rangeTotals.table)}
                  </span>
                </div>
                <div className="pt-1.5 border-t border-[#2a1d15]/8 space-y-1.5 text-[11px] text-[#5e4d41]">
                  <div className="flex items-center justify-between gap-2">
                    <span>Stok di bawah min</span>
                    <button
                      type="button"
                      onClick={() => onNavigate('A5')}
                      className="font-semibold text-[#8a532c] hover:underline tabular-nums cursor-pointer"
                    >
                      {lowStockIngredients.length} bahan kritis
                    </button>
                  </div>
                  {lowStockIngredients.length > 0 && onQuickPurchase && (
                    <div className="flex flex-wrap gap-1.5">
                      {lowStockIngredients.slice(0, 3).map((ing) => (
                        <button
                          key={ing.id}
                          type="button"
                          onClick={() => onQuickPurchase(ing.id)}
                          className="rounded-full bg-[#3a2619] text-[#f0cfa6] px-2.5 py-0.5 text-[10px] font-semibold hover:bg-[#4a3122] transition-colors cursor-pointer"
                        >
                          + Beli {ing.name}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </motion.section>

          {/* Toastbox + Kesehatan HPP */}
          <div className="col-span-12 lg:col-span-5 flex flex-col gap-3.5">
            <motion.div
              initial={{ opacity: 0, y: 20, scale: 0.98, filter: 'blur(6px)' }}
              animate={{ opacity: 1, y: 0, scale: 1, filter: 'blur(0px)' }}
              transition={{ duration: 0.6, delay: 0.34, ease: EASE_RISE }}
              className="admin-toastbox p-3 min-h-[84px] flex items-center overflow-hidden"
            >
              {currentAlert && (
                <AnimatePresence mode="wait">
                  <motion.div
                    key={`${currentAlert.id}-${alertIdx}`}
                    initial={{ y: 28, opacity: 0 }}
                    animate={{ y: 0, opacity: 1 }}
                    exit={{ y: -28, opacity: 0 }}
                    transition={{ duration: 0.35, ease: EASE_RISE }}
                    className="w-full flex items-center gap-2.5 bg-white rounded-full py-2 pl-2.5 pr-2 shadow-[0_8px_0_-3px_rgba(255,255,255,0.32),0_16px_0_-7px_rgba(255,255,255,0.14)]"
                  >
                    <span className="w-8 h-8 rounded-full bg-[#f3e2cc] text-[#a0673f] grid place-items-center shrink-0">
                      <PackageOpen className="w-4 h-4" aria-hidden="true" />
                    </span>
                    <div className="min-w-0 flex-1 leading-tight">
                      <div className="text-xs font-semibold text-[#2a1d15] truncate">
                        {currentAlert.title}
                      </div>
                      <div className="text-[11px] text-[#5e4d41] truncate mt-0.5">
                        {currentAlert.sub}
                      </div>
                    </div>
                    {currentAlert.ingredientId && onQuickPurchase && (
                      <button
                        type="button"
                        onClick={() => onQuickPurchase(currentAlert.ingredientId!)}
                        className="shrink-0 rounded-full bg-[#3a2619] text-[#f0cfa6] px-2.5 py-1 text-[10.5px] font-semibold hover:bg-[#4a3122] transition-colors cursor-pointer"
                      >
                        + Beli Stok
                      </button>
                    )}
                    <div className="relative w-8 h-8 shrink-0">
                      <svg viewBox="0 0 34 34" className="absolute inset-0 -rotate-90 w-full h-full">
                        <circle
                          cx="17"
                          cy="17"
                          r="15"
                          fill="none"
                          stroke="rgba(42,29,21,0.1)"
                          strokeWidth="2.5"
                        />
                        <circle
                          key={`ring-${alertIdx}`}
                          cx="17"
                          cy="17"
                          r="15"
                          fill="none"
                          stroke="#a0673f"
                          strokeWidth="2.5"
                          className="admin-ring-progress"
                        />
                      </svg>
                      <button
                        type="button"
                        onClick={() =>
                          setAlertIdx((prev) => (prev + 1) % Math.max(1, rotatingAlerts.length))
                        }
                        aria-label="Peringatan berikutnya"
                        className="absolute inset-1 rounded-full grid place-items-center text-[#2a1d15] hover:bg-[#2a1d15]/6 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </motion.div>
                </AnimatePresence>
              )}
            </motion.div>

            <motion.section
              initial={{ opacity: 0, y: 20, scale: 0.98, filter: 'blur(6px)' }}
              animate={{ opacity: 1, y: 0, scale: 1, filter: 'blur(0px)' }}
              transition={{ duration: 0.6, delay: 0.4, ease: EASE_RISE }}
              className="admin-card admin-card-hov p-3 flex flex-col sm:flex-row gap-3.5 flex-1"
            >
              <div
                className="sm:w-[44%] rounded-2xl p-3.5 flex flex-col justify-between"
                style={{ background: 'linear-gradient(170deg, #f3e2cc, #f6e6d6)' }}
              >
                <div className="w-8 h-8 rounded-[10px] bg-[#2e1f17] text-[#e3bd8f] grid place-items-center mb-2">
                  <Zap className="w-4 h-4" aria-hidden="true" />
                </div>
                <div>
                  <div className="text-sm font-semibold text-[#2a1d15]">Kesehatan HPP</div>
                  <ul className="mt-2 space-y-1 text-[11px] text-[#6a5546] tabular-nums">
                    <li className="flex items-center gap-1.5">
                      <Check className="w-3 h-3 text-[#a0673f] shrink-0" aria-hidden="true" />
                      <span>{healthyMarginCount} menu margin sehat</span>
                    </li>
                    <li className="flex items-center gap-1.5">
                      <Flame className="w-3 h-3 text-[#c77d4f] shrink-0" aria-hidden="true" />
                      <span>{thinMarginCount} menu margin tipis</span>
                    </li>
                    <li className="flex items-center gap-1.5">
                      <Timer className="w-3 h-3 text-[#a0673f] shrink-0" aria-hidden="true" />
                      <span>Hitung otomatis / gram</span>
                    </li>
                  </ul>
                </div>
              </div>

              <div className="flex-1 flex flex-col justify-center py-1 pr-1">
                <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#a0673f]">
                  Perlu Perhatian
                </span>
                <h3 className="font-display text-2xl font-semibold text-[#2a1d15] leading-tight mt-1">
                  {lowestMarginMenu?.name ?? 'Belum ada menu'}
                </h3>
                <p className="text-xs text-[#5e4d41] mt-1 tabular-nums">
                  Margin {(lowestMarginMenu?.marginPercent ?? 0).toFixed(1)}% · HPP{' '}
                  {formatRp(lowestMarginMenu?.hpp ?? 0)}
                </p>
                <div className="mt-3.5">
                  <button
                    type="button"
                    onClick={() => onEditRecipe(lowestMarginMenu?.id ?? menus[0]?.id ?? '')}
                    className="min-h-[38px] px-4 rounded-full text-xs font-semibold text-[#2e1f17] inline-flex items-center gap-1.5 hover:-translate-y-0.5 transition-transform cursor-pointer shadow-[0_10px_20px_-10px_rgba(160,103,63,0.75)]"
                    style={{ background: 'linear-gradient(180deg, #ecd0aa, #d4a874)' }}
                  >
                    <ChefHat className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Optimalkan HPP</span>
                  </button>
                </div>
              </div>
            </motion.section>
          </div>
        </div>

        {/* Right Column: Calendar, Margin Menu, Audit & Aktivitas */}
        <div className="flex flex-col gap-4">
          <motion.section
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.55, delay: 0.14, ease: EASE_RISE }}
            className="px-1 pt-1"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-display text-2xl font-semibold tracking-tight text-[#2a1d15]">
                {activeMonthHeader}
              </h2>
              <div className="flex items-center gap-1.5">
                {(selectedDateKey !== todayKey || weekOffset !== 0) && (
                  <button
                    type="button"
                    onClick={() => {
                      setWeekOffset(0);
                      setSelectedDateKey(todayKey);
                    }}
                    className="h-8 px-3 rounded-full bg-[#3a2619] text-[#f0cfa6] text-[11px] font-semibold shadow-sm hover:bg-[#4a3122] transition-colors cursor-pointer"
                  >
                    Hari Ini
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setWeekOffset((w) => w - 1)}
                  aria-label="Minggu sebelumnya"
                  className="w-8 h-8 rounded-full bg-white grid place-items-center text-[#2a1d15] shadow-sm active:scale-90 transition-transform cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => setWeekOffset((w) => Math.min(0, w + 1))}
                  aria-label="Minggu berikutnya"
                  className="w-8 h-8 rounded-full bg-white grid place-items-center text-[#2a1d15] shadow-sm active:scale-90 transition-transform cursor-pointer"
                >
                  <ChevronRight className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-7 gap-1 mt-3">
              {calendarDays.map((d) => {
                const active = selectedDateKey === d.key;
                const isTodayCell = d.key === todayKey;
                return (
                  <button
                    key={d.key}
                    type="button"
                    onClick={() => {
                      setAutoSnappedFromToday(false);
                      setSelectedDateKey(d.key);
                    }}
                    className={`relative py-2 rounded-[14px] text-center transition-colors cursor-pointer ${
                      active ? 'text-[#fbf1e6]' : 'text-[#2a1d15] hover:bg-white/50'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="a2-cal-pill"
                        transition={SPRING_SNAPPY}
                        className="absolute inset-0 rounded-[14px] bg-[#2e1f17] shadow-[0_10px_18px_-10px_rgba(58,36,22,0.85)]"
                      />
                    )}
                    <span className="relative z-10 block text-[10.5px] opacity-70">{d.day}</span>
                    <span className="relative z-10 block text-[15px] font-semibold tabular-nums my-0.5">
                      {d.date}
                    </span>
                    <span className="relative z-10 flex justify-center h-1">
                      {isTodayCell && (
                        <i
                          aria-label="Hari ini"
                          className="w-1.5 h-1.5 rounded-full bg-[#c9864a]"
                        />
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
          </motion.section>

          <motion.section
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.55, delay: 0.24, ease: EASE_RISE }}
            className="admin-card p-3.5 pb-2.5"
          >
            <div className="flex items-center justify-between gap-2 mb-2.5 px-0.5">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setMenuCarouselMode('bestseller')}
                  className={`rounded-full px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                    menuCarouselMode === 'bestseller'
                      ? 'bg-[#2e1f17] text-[#fbf1e6]'
                      : 'text-[#6a5546] hover:bg-[#2a1d15]/8'
                  }`}
                >
                  Menu Terlaris
                </button>
                <button
                  type="button"
                  onClick={() => setMenuCarouselMode('margin')}
                  className={`rounded-full px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                    menuCarouselMode === 'margin'
                      ? 'bg-[#2e1f17] text-[#fbf1e6]'
                      : 'text-[#6a5546] hover:bg-[#2a1d15]/8'
                  }`}
                >
                  Margin Menu
                </button>
              </div>
              <button
                type="button"
                onClick={() => onEditRecipe(lowestMarginMenu?.id ?? menus[0]?.id ?? '')}
                className="text-xs font-semibold text-[#a0673f] hover:text-[#2e1f17] transition-colors cursor-pointer"
              >
                Kelola
              </button>
            </div>

            <div className="flex gap-2.5 overflow-x-auto pb-2 snap-x">
              {menuCarouselMode === 'bestseller' && topMenus.length > 0
                ? topMenus.map((tm, idx) => {
                    const matched = menus.find((m) => m.id === tm.menuItemId);
                    return (
                      <button
                        key={tm.menuItemId}
                        type="button"
                        onClick={() => onEditRecipe(tm.menuItemId)}
                        className="snap-start flex-none w-[148px] text-left bg-white rounded-[18px] p-1.5 border border-[#2a1d15]/6 shadow-sm hover:-translate-y-1 transition-transform cursor-pointer"
                      >
                        <div className="relative h-[84px] rounded-[13px] overflow-hidden bg-[#ede6df]">
                          <img
                            src={
                              matched
                                ? getMenuPhoto(matched)
                                : '/images/v2/hero-iced-palm-latte.webp'
                            }
                            alt={tm.name}
                            width={160}
                            height={100}
                            loading="lazy"
                            className="w-full h-full object-cover object-[center_26%]"
                          />
                          <span className="absolute left-1.5 top-1.5 text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#3a2619]/90 text-[#f0cfa6] tabular-nums">
                            #{idx + 1}
                          </span>
                          <span className="absolute right-1.5 bottom-1.5 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-[#163B28] text-[#F5ECE2] tabular-nums">
                            {tm.qty} terjual
                          </span>
                        </div>
                        <div className="px-1 pt-2 pb-1">
                          <div className="font-display font-semibold text-[15px] leading-tight text-[#2a1d15] line-clamp-2 min-h-[36px]">
                            {tm.name}
                          </div>
                          <div className="flex items-center justify-between text-[10.5px] text-[#5e4d41] mt-1 tabular-nums">
                            <span>Margin {tm.marginPct.toFixed(0)}%</span>
                            <span className="font-semibold text-[#7a4a2b]">
                              {formatRp(tm.revenue)}
                            </span>
                          </div>
                        </div>
                      </button>
                    );
                  })
                : menuAnalytics.slice(0, 6).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => onEditRecipe(item.id)}
                      className="snap-start flex-none w-[144px] text-left bg-white rounded-[18px] p-1.5 border border-[#2a1d15]/6 shadow-sm hover:-translate-y-1 transition-transform cursor-pointer"
                    >
                      <div className="relative h-[84px] rounded-[13px] overflow-hidden bg-[#ede6df]">
                        <img
                          src={getMenuPhoto(item)}
                          alt={item.name}
                          width={160}
                          height={100}
                          loading="lazy"
                          className="w-full h-full object-cover object-[center_26%]"
                        />
                        <span
                          className={`absolute right-1.5 bottom-1.5 text-[10px] font-semibold px-2 py-0.5 rounded-full tabular-nums ${
                            item.marginPercent < 55
                              ? 'bg-rose-700 text-white'
                              : 'bg-[#2e1f17] text-[#fbf1e6]'
                          }`}
                        >
                          {item.marginPercent.toFixed(0)}%
                        </span>
                      </div>
                      <div className="px-1 pt-2 pb-1">
                        <div className="font-display font-semibold text-[15px] leading-tight text-[#2a1d15] line-clamp-2 min-h-[36px]">
                          {item.name}
                        </div>
                        <div className="flex items-center justify-between text-[10.5px] text-[#5e4d41] mt-1 tabular-nums">
                          <span className="inline-flex items-center gap-0.5">
                            <Calendar className="w-2.5 h-2.5" aria-hidden="true" />
                            HPP {formatRp(item.hpp)}
                          </span>
                          <span className="font-semibold text-[#7a4a2b]">{formatRp(item.price)}</span>
                        </div>
                      </div>
                    </button>
                  ))}
            </div>
          </motion.section>

          <motion.section
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.55, delay: 0.34, ease: EASE_RISE }}
            className="admin-card p-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-[16px] font-semibold text-[#2a1d15]">Audit &amp; Aktivitas</h2>
              <button
                type="button"
                onClick={() => onNavigate('A11')}
                title="Buka seluruh log aktivitas"
                className="w-7 h-7 rounded-full bg-[#2e1f17] text-[#fbf1e6] grid place-items-center hover:bg-[#4a3122] transition-colors cursor-pointer"
              >
                <Bell className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>

            <div className="flex gap-3.5 text-xs mt-2.5 mb-2.5 border-b border-[#2a1d15]/8 overflow-x-auto">
              {LOG_TABS.map((t) => {
                const active = logFilter === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setLogFilter(t.id)}
                    className={`relative pb-2 font-medium whitespace-nowrap transition-colors cursor-pointer ${
                      active ? 'text-[#a0673f]' : 'text-[#5e4d41] hover:text-[#2a1d15]'
                    }`}
                  >
                    {t.label}
                    {active && (
                      <motion.span
                        layoutId="a2-log-underline"
                        transition={SPRING_SNAPPY}
                        className="absolute left-0 right-0 -bottom-[1px] h-[2px] rounded-full bg-[#a0673f]"
                      />
                    )}
                  </button>
                );
              })}
            </div>

            <div className="space-y-2 max-h-[260px] overflow-y-auto pr-0.5">
              {filteredLogs.length === 0 ? (
                <div className="text-xs text-[#5e4d41] text-center py-6">
                  Belum ada log untuk kategori ini.
                </div>
              ) : (
                filteredLogs.slice(0, 8).map((log, i) => (
                  <motion.div
                    key={log.id}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: i * 0.04 }}
                    className="bg-white rounded-2xl p-2.5 shadow-[0_6px_16px_-12px_rgba(0,0,0,0.28)] flex items-start gap-2.5"
                  >
                    <span className="w-8 h-8 rounded-full bg-[#f3e2cc] text-[#7a4a2b] grid place-items-center shrink-0">
                      <ShieldAlert className="w-4 h-4" aria-hidden="true" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-medium text-[#2a1d15] leading-snug">
                        {formatLogTitle(log)}
                      </p>
                      <div className="flex items-center justify-between text-[10.5px] text-[#5e4d41] mt-1">
                        <span>{log.userName}</span>
                        <span className="tabular-nums">{formatTimeShort(log.createdAt)}</span>
                      </div>
                    </div>
                  </motion.div>
                ))
              )}
            </div>
          </motion.section>
        </div>
      </div>
    </div>
  );
};
