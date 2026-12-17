import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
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
  TrendingUp,
  X,
  Zap,
} from 'lucide-react';
import {
  DEMO_ACTIVITY_LOGS,
  DEMO_INGREDIENTS,
  DEMO_MENU_ITEMS,
  REVENUE_TREND_14D,
  type PlayTable,
  type RecipeLine,
} from '../data/demoData';
import {
  calculateMarginPercent,
  calculateRecipeHpp,
  formatNumber,
  formatRp,
} from '../lib/engine';
import type { ScreenId } from '../App';
import { AnimatedRupiah, SPRING_SNAPPY } from '../components/MotionPrimitives';

interface A2DashboardProps {
  recipes: Record<string, RecipeLine[]>;
  menuPrices: Record<string, number>;
  tables: PlayTable[];
  onEditRecipe: (menuId: string) => void;
  onNavigate: (screen: ScreenId) => void;
}

const EASE_RISE = [0.2, 0.8, 0.2, 1] as const;

const SHIFT_TEAM = [
  { id: 'ap', name: 'Andi Pratama', role: 'Pemilik', bg: '#e3bd8f', fg: '#2e1f17' },
  { id: 'rk', name: 'Rina Kusuma', role: 'Manajer', bg: '#c9864a', fg: '#fbf1e6' },
  { id: 'sd', name: 'Sari Dewi', role: 'Kasir Shift', bg: '#a0673f', fg: '#fbf1e6' },
  { id: 'ba', name: 'Bagas Arya', role: 'Head Barista', bg: '#4a3122', fg: '#f3e2cc' },
];

const LOG_TABS: {
  id: 'all' | 'void_item' | 'discount' | 'stock_opname' | 'cash_variance';
  label: string;
}[] = [
  { id: 'all', label: 'Semua' },
  { id: 'void_item', label: 'Void' },
  { id: 'discount', label: 'Diskon' },
  { id: 'stock_opname', label: 'Stok' },
  { id: 'cash_variance', label: 'Kas' },
];

const CALENDAR_DAYS = [
  { day: 'Sen', date: 24, dots: 2 },
  { day: 'Sel', date: 25, dots: 1 },
  { day: 'Rab', date: 26, dots: 3 },
  { day: 'Kam', date: 27, dots: 2 },
  { day: 'Jum', date: 28, dots: 3 },
  { day: 'Sab', date: 29, dots: 3 },
];

export const A2Dashboard: React.FC<A2DashboardProps> = ({
  recipes,
  menuPrices,
  tables,
  onEditRecipe,
  onNavigate,
}) => {
  const [trendRange, setTrendRange] = useState<'7d' | '14d'>('7d');
  const [impactMode, setImpactMode] = useState<'omzet' | 'order'>('omzet');
  const [logFilter, setLogFilter] = useState<
    'all' | 'void_item' | 'discount' | 'stock_opname' | 'cash_variance'
  >('all');
  const [selectedDayIdx, setSelectedDayIdx] = useState<number>(5);
  const [weekOffset, setWeekOffset] = useState<number>(0);
  const [exportSuccess, setExportSuccess] = useState<string | null>(null);
  const [alertIdx, setAlertIdx] = useState<number>(0);

  const trendData = trendRange === '7d' ? REVENUE_TREND_14D.slice(-7) : REVENUE_TREND_14D;
  const maxDayTotal = Math.max(...trendData.map((d) => d.fnbRevenue + d.tableRevenue));

  const todayPoint = REVENUE_TREND_14D[REVENUE_TREND_14D.length - 1];
  const lastWeekPoint = REVENUE_TREND_14D[REVENUE_TREND_14D.length - 8];
  const todayTotal = todayPoint.fnbRevenue + todayPoint.tableRevenue;
  const lastWeekTotal = lastWeekPoint.fnbRevenue + lastWeekPoint.tableRevenue;
  const growthPct = Math.round(((todayTotal - lastWeekTotal) / lastWeekTotal) * 100);
  const orderGrowthPct = Math.round(
    ((todayPoint.ordersCount - lastWeekPoint.ordersCount) / lastWeekPoint.ordersCount) * 100
  );

  const rangeTotals = useMemo(() => {
    const fnb = trendData.reduce((s, d) => s + d.fnbRevenue, 0);
    const table = trendData.reduce((s, d) => s + d.tableRevenue, 0);
    const orders = trendData.reduce((s, d) => s + d.ordersCount, 0);
    return { fnb, table, total: fnb + table, orders };
  }, [trendData]);

  const fnbSharePct = Math.round((todayPoint.fnbRevenue / todayTotal) * 100);
  const tableSharePct = 100 - fnbSharePct;
  const runningTablesCount = tables.filter((t) => t.status !== 'available').length;

  const lowStockIngredients = useMemo(
    () => DEMO_INGREDIENTS.filter((ing) => ing.stockBalance < ing.minStock),
    []
  );

  const menuAnalytics = useMemo(() => {
    const ingMap = new Map(DEMO_INGREDIENTS.map((i) => [i.id, i]));
    return DEMO_MENU_ITEMS.map((m) => {
      const price = menuPrices[m.id] ?? m.price;
      const lines = recipes[m.id] ?? [];
      const hpp = calculateRecipeHpp(
        lines.map((l) => ({
          qty: l.qty,
          avgCostPer1000: ingMap.get(l.ingredientId)?.avgCostPer1000 ?? 0,
        }))
      );
      const marginPct = calculateMarginPercent(price, hpp);
      return { ...m, price, hpp, marginPct, revenueToday: price * m.soldToday };
    }).sort((a, b) => a.marginPct - b.marginPct);
  }, [recipes, menuPrices]);

  const lowestMarginMenu = menuAnalytics[0];
  const healthyMarginCount = menuAnalytics.filter((m) => m.marginPct >= 65).length;
  const thinMarginCount = menuAnalytics.filter((m) => m.marginPct < 55).length;

  const rotatingAlerts = useMemo(() => {
    const stockItems = lowStockIngredients.map((ing) => ({
      id: `stk-${ing.id}`,
      title: `Stok ${ing.name} menipis`,
      sub: `Sisa ${formatNumber(ing.stockBalance)} ${ing.baseUnit} · Min ${formatNumber(ing.minStock)} ${ing.baseUnit}`,
    }));
    const logItems = DEMO_ACTIVITY_LOGS.slice(0, 2).map((l) => ({
      id: `log-${l.id}`,
      title: l.detail,
      sub: `${l.actor} · ${l.time}`,
    }));
    return [...stockItems, ...logItems];
  }, [lowStockIngredients]);

  useEffect(() => {
    if (rotatingAlerts.length <= 1) return;
    const timer = window.setInterval(() => {
      setAlertIdx((prev) => (prev + 1) % rotatingAlerts.length);
    }, 6000);
    return () => window.clearInterval(timer);
  }, [rotatingAlerts.length]);

  const currentAlert = rotatingAlerts[alertIdx % Math.max(1, rotatingAlerts.length)];

  const filteredLogs = DEMO_ACTIVITY_LOGS.filter(
    (l) => logFilter === 'all' || l.action === logFilter
  );

  const handleExport = (fmt: 'CSV' | 'PDF') => {
    setExportSuccess(`Laporan ${fmt} 29 Nov 2026 siap diunduh.`);
    window.setTimeout(() => setExportSuccess(null), 2600);
  };

  const pillBars =
    impactMode === 'omzet'
      ? [
          { label: 'Minggu Lalu', h: 52, highlight: false },
          { label: 'Hari Ini', h: 92, highlight: true, tag: `+${growthPct}%` },
          { label: 'Target', h: 72, highlight: false },
        ]
      : [
          { label: 'Minggu Lalu', h: 58, highlight: false },
          { label: 'Hari Ini', h: 86, highlight: true, tag: `+${orderGrowthPct}%` },
          { label: 'Target', h: 76, highlight: false },
        ];

  const targetProgressTicks = Math.min(44, Math.round((todayTotal / 15000000) * 44));

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_340px] gap-[18px] items-start">
        <div className="grid grid-cols-12 gap-3.5">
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
                Dashboard Pemilik · 29 Nov 2026 (06.00 WITA)
              </div>
              <h1 className="text-[clamp(22px,2.3vw,30px)] font-medium tracking-[-0.02em] leading-[1.12] text-[#fbf1e6]">
                Operasional outlet selalu{' '}
                <em className="font-display italic font-normal text-[#f0cfa6] text-[1.18em]">
                  terkendali
                </em>{' '}
                hari ini
              </h1>
              <p className="text-xs text-[#faecdc]/65 max-w-md leading-relaxed">
                Pantau omzet F&amp;B dan 8 meja biliar 9-feet, audit log kasir offline, serta
                kalkulasi margin HPP otomatis secara real-time.
              </p>
            </div>

            <div className="relative z-10 flex flex-col items-start md:items-end justify-between gap-3 shrink-0">
              <div className="flex items-center gap-2">
                <span className="text-xs text-[#faecdc]/65 mr-1">+2 shift</span>
                <div className="flex items-center">
                  {SHIFT_TEAM.map((m, i) => (
                    <motion.span
                      key={m.id}
                      initial={{ scale: 0 }}
                      animate={{ scale: 1 }}
                      transition={{ delay: 0.25 + i * 0.07, type: 'spring', stiffness: 360, damping: 22 }}
                      title={`${m.name} (${m.role})`}
                      className="w-8 h-8 rounded-full border-2 border-[#2e1f17] -ml-2 first:ml-0 grid place-items-center text-[11px] font-bold"
                      style={{ background: m.bg, color: m.fg }}
                    >
                      {m.id.toUpperCase()}
                    </motion.span>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => onEditRecipe(lowestMarginMenu?.id ?? 'menu-5')}
                  className="min-h-[38px] px-4 rounded-full text-xs font-semibold text-[#3b1a08] inline-flex items-center gap-1.5 shadow-[0_8px_20px_-8px_rgba(201,134,74,0.85)] hover:-translate-y-0.5 active:scale-95 transition-transform cursor-pointer"
                  style={{ background: 'linear-gradient(180deg, #e0a96d, #c9864a)' }}
                >
                  <ChefHat className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Buka Editor HPP</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleExport('CSV')}
                  className="min-h-[38px] px-3.5 rounded-full text-xs font-medium text-[#faecdc]/85 border border-white/15 hover:bg-white/10 inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 text-[#e3bd8f]" aria-hidden="true" />
                  <span>Ekspor CSV</span>
                </button>
              </div>
            </div>
          </motion.section>

          <AnimatePresence>
            {exportSuccess && (
              <motion.div
                role="status"
                aria-live="polite"
                initial={{ opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                className="col-span-12 px-4 py-2.5 rounded-2xl bg-[#163B28] text-[#F5ECE2] text-xs font-semibold flex items-center gap-2"
              >
                <CheckCircle2 className="w-4 h-4 text-[#5EB585] shrink-0" aria-hidden="true" />
                <span>{exportSuccess}</span>
              </motion.div>
            )}
          </AnimatePresence>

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
                  {runningTablesCount}/8 aktif
                </span>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('K4')}
                aria-label="Buka peta meja K4"
                className="w-8 h-8 rounded-full grid place-items-center text-[#2a1d15] hover:bg-[#2a1d15]/8 transition-colors cursor-pointer"
              >
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className="grid grid-cols-4 gap-2 mt-3">
              {tables.map((tb, idx) => {
                const isRunning = tb.status !== 'available';
                return (
                  <motion.button
                    key={tb.id}
                    type="button"
                    initial={{ scale: 0.8, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    transition={{ delay: 0.25 + idx * 0.04, type: 'spring', stiffness: 320, damping: 24 }}
                    onClick={() => onNavigate('K4')}
                    className={`relative rounded-2xl py-2.5 px-1.5 text-center border transition-transform hover:-translate-y-0.5 cursor-pointer ${
                      isRunning
                        ? 'bg-[#2e1f17] text-[#fbf1e6] border-[#2e1f17] shadow-sm'
                        : 'bg-[#2a1d15]/[0.04] text-[#2a1d15] border-[#2a1d15]/8 hover:border-[#a0673f]/40'
                    }`}
                  >
                    <span
                      className={`absolute top-1.5 right-1.5 w-2 h-2 rounded-full ${
                        tb.status === 'warning'
                          ? 'bg-amber-400'
                          : isRunning
                            ? 'bg-[#e3bd8f]'
                            : 'bg-[#5EB585]'
                      }`}
                    />
                    <div className="font-display font-semibold text-lg leading-none">
                      {tb.code}
                    </div>
                    <div
                      className={`text-[10px] mt-1 font-medium ${
                        isRunning ? 'text-[#e3bd8f]' : 'text-[#8a786b]'
                      }`}
                    >
                      {isRunning ? 'Main' : 'Siap'}
                    </div>
                  </motion.button>
                );
              })}
            </div>
          </motion.section>

          <motion.section
            initial={{ opacity: 0, y: 20, scale: 0.98, filter: 'blur(6px)' }}
            animate={{ opacity: 1, y: 0, scale: 1, filter: 'blur(0px)' }}
            transition={{ duration: 0.6, delay: 0.16, ease: EASE_RISE }}
            className="admin-card admin-card-hov col-span-12 sm:col-span-7 md:col-span-4 p-4 flex flex-col justify-between min-h-[214px]"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#8a786b]">Omzet Hari Ini</span>
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full bg-[#163B28]/12 text-[#163B28] tabular-nums">
                <TrendingUp className="w-3 h-3" aria-hidden="true" />+{growthPct}%
              </span>
            </div>

            <div className="my-2">
              <AnimatedRupiah
                value={todayTotal}
                className="text-[clamp(24px,2.2vw,30px)] font-semibold tracking-[-0.03em] text-[#2a1d15] tabular-nums block leading-tight"
              />
              <span className="text-[11px] text-[#8a786b] tabular-nums">
                {todayPoint.ordersCount} transaksi · rata-rata{' '}
                {formatRp(Math.round(todayTotal / todayPoint.ordersCount))}
              </span>
            </div>

            <div>
              <div className="flex gap-1.5 items-end">
                <div style={{ flex: fnbSharePct }} className="space-y-1">
                  <span className="block text-[10.5px] text-[#8a786b] border-l border-[#2a1d15]/12 pl-1.5 truncate tabular-nums">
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
                <div style={{ flex: tableSharePct }} className="space-y-1">
                  <span className="block text-[10.5px] text-[#8a786b] border-l border-[#2a1d15]/12 pl-1.5 truncate tabular-nums">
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
                  impactMode === 'omzet' ? 'text-[#2a1d15]' : 'text-[#8a786b] hover:text-[#2a1d15]'
                }`}
              >
                Omzet
              </button>
              <button
                type="button"
                onClick={() => setImpactMode('order')}
                className={`transition-colors cursor-pointer ${
                  impactMode === 'order' ? 'text-[#2a1d15]' : 'text-[#8a786b] hover:text-[#2a1d15]'
                }`}
              >
                Order
              </button>
            </div>

            <div className="flex-1 flex items-end justify-center gap-3 pt-7 pb-1">
              {pillBars.map((bar) => (
                <div key={bar.label} className="relative h-[118px] flex items-end">
                  <motion.div
                    initial={{ height: 0 }}
                    animate={{ height: `${bar.h}%` }}
                    transition={{ duration: 0.85, ease: EASE_RISE }}
                    className={`relative w-8 rounded-full ${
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
                      <span className="absolute left-1/2 -translate-x-1/2 -top-6 bg-[#2e1f17] text-[#fbf1e6] text-[10.5px] font-semibold px-2 py-0.5 rounded-full whitespace-nowrap tabular-nums">
                        {bar.tag}
                      </span>
                    )}
                  </motion.div>
                </div>
              ))}
            </div>
            <div className="text-[10.5px] text-center text-[#8a786b]">vs minggu lalu</div>
          </motion.section>

          <motion.section
            initial={{ opacity: 0, y: 20, scale: 0.98, filter: 'blur(6px)' }}
            animate={{ opacity: 1, y: 0, scale: 1, filter: 'blur(0px)' }}
            transition={{ duration: 0.6, delay: 0.28, ease: EASE_RISE }}
            className="admin-card admin-card-hov col-span-12 lg:col-span-7 p-4 sm:p-5 space-y-4"
          >
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <h2 className="text-[17px] font-semibold tracking-[-0.01em] text-[#2a1d15]">
                Statistik Pendapatan
              </h2>
              <div className="inline-flex bg-[#2a1d15]/[0.06] rounded-full p-1">
                {(['7d', '14d'] as const).map((r) => {
                  const active = trendRange === r;
                  return (
                    <button
                      key={r}
                      type="button"
                      onClick={() => setTrendRange(r)}
                      className={`relative px-3 py-1 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                        active ? 'text-[#fbf1e6]' : 'text-[#8a786b] hover:text-[#2a1d15]'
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
              <span className="text-xs text-[#8a786b]">transaksi selesai</span>
            </div>

            <div className="space-y-1.5">
              <div className="flex gap-[3px] h-4" aria-label="Progres target harian">
                {Array.from({ length: 44 }, (_, i) => {
                  const active = i < targetProgressTicks;
                  return (
                    <span
                      key={i}
                      className="flex-1 rounded-[3px] transition-colors duration-300"
                      style={{
                        transitionDelay: `${i * 16}ms`,
                        background: active
                          ? 'linear-gradient(180deg, #b97c4f, #7a4a2b)'
                          : 'rgba(42, 29, 21, 0.08)',
                      }}
                    />
                  );
                })}
              </div>
              <div className="flex justify-between text-[11px] text-[#8a786b] tabular-nums">
                <span>Capaian target harian: {Math.round((todayTotal / 15000000) * 100)}%</span>
                <span>Target Rp15.000.000</span>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div className="rounded-2xl bg-[#2a1d15]/[0.035] p-3.5 flex flex-col justify-between">
                <div className="flex items-center justify-between text-xs text-[#8a786b] mb-2">
                  <span>Tren Harian ({trendRange === '7d' ? '7H' : '14H'})</span>
                  <span className="font-semibold text-[#2a1d15] tabular-nums">
                    Puncak {formatRp(maxDayTotal)}
                  </span>
                </div>
                <div className="h-16 flex items-end gap-1">
                  {trendData.map((d) => {
                    const tot = d.fnbRevenue + d.tableRevenue;
                    const pct = Math.max(18, Math.round((tot / maxDayTotal) * 100));
                    return (
                      <div
                        key={d.dateLabel}
                        title={`${d.dateLabel}: ${formatRp(tot)}`}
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
                  <span className="text-xs text-[#8a786b]">Total F&amp;B</span>
                  <span className="text-sm font-semibold text-[#2a1d15] tabular-nums">
                    {formatRp(rangeTotals.fnb)}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-xs text-[#8a786b]">Total Meja Biliar</span>
                  <span className="text-sm font-semibold text-[#7a4a2b] tabular-nums">
                    {formatRp(rangeTotals.table)}
                  </span>
                </div>
                <div className="pt-1.5 border-t border-[#2a1d15]/8 flex items-center justify-between text-[11px] text-[#8a786b]">
                  <span>Stok di bawah min</span>
                  <span className="font-semibold text-[#a0673f] tabular-nums">
                    {lowStockIngredients.length} bahan kritis
                  </span>
                </div>
              </div>
            </div>
          </motion.section>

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
                      <div className="text-[11px] text-[#8a786b] truncate mt-0.5">
                        {currentAlert.sub}
                      </div>
                    </div>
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
                          setAlertIdx((prev) => (prev + 1) % rotatingAlerts.length)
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
                  {lowestMarginMenu?.name ?? 'Ceremonial Uji Matcha'}
                </h3>
                <p className="text-xs text-[#8a786b] mt-1 tabular-nums">
                  Margin {lowestMarginMenu?.marginPct.toFixed(1)}% · HPP{' '}
                  {formatRp(lowestMarginMenu?.hpp ?? 0)}
                </p>
                <div className="mt-3.5">
                  <button
                    type="button"
                    onClick={() => onEditRecipe(lowestMarginMenu?.id ?? 'menu-5')}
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

        <div className="flex flex-col gap-4">
          <motion.section
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.55, delay: 0.14, ease: EASE_RISE }}
            className="px-1 pt-1"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-display text-2xl font-semibold tracking-tight text-[#2a1d15]">
                November, 2026
              </h2>
              <div className="flex items-center gap-1.5">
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
                  onClick={() => setWeekOffset((w) => w + 1)}
                  aria-label="Minggu berikutnya"
                  className="w-8 h-8 rounded-full bg-white grid place-items-center text-[#2a1d15] shadow-sm active:scale-90 transition-transform cursor-pointer"
                >
                  <ChevronRight className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-6 gap-1 mt-3">
              {CALENDAR_DAYS.map((d, idx) => {
                const active = selectedDayIdx === idx;
                const displayDate = Math.max(1, Math.min(30, d.date + weekOffset * 7));
                return (
                  <button
                    key={d.day}
                    type="button"
                    onClick={() => setSelectedDayIdx(idx)}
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
                      {displayDate}
                    </span>
                    <span className="relative z-10 flex gap-[2px] justify-center h-1">
                      {Array.from({ length: d.dots }).map((_, dotIdx) => (
                        <i key={dotIdx} className="w-[3px] h-[3px] rounded-full bg-current opacity-65" />
                      ))}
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
            <div className="flex items-center justify-between mb-2.5 px-0.5">
              <h2 className="text-[16px] font-semibold text-[#2a1d15]">Margin Menu</h2>
              <button
                type="button"
                onClick={() => onEditRecipe(lowestMarginMenu?.id ?? 'menu-5')}
                className="text-xs font-semibold text-[#a0673f] hover:text-[#2e1f17] transition-colors cursor-pointer"
              >
                Kelola
              </button>
            </div>

            <div className="flex gap-2.5 overflow-x-auto pb-2 snap-x">
              {menuAnalytics.slice(0, 6).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onEditRecipe(item.id)}
                  className="snap-start flex-none w-[144px] text-left bg-white rounded-[18px] p-1.5 border border-[#2a1d15]/6 shadow-sm hover:-translate-y-1 transition-transform cursor-pointer"
                >
                  <div className="relative h-[84px] rounded-[13px] overflow-hidden bg-[#ede6df]">
                    <img
                      src={item.image}
                      alt={item.name}
                      width={160}
                      height={100}
                      loading="lazy"
                      className="w-full h-full object-cover object-[center_26%]"
                    />
                    <span
                      className={`absolute right-1.5 bottom-1.5 text-[10px] font-semibold px-2 py-0.5 rounded-full tabular-nums ${
                        item.marginPct < 55
                          ? 'bg-rose-700 text-white'
                          : 'bg-[#2e1f17] text-[#fbf1e6]'
                      }`}
                    >
                      {item.marginPct.toFixed(0)}%
                    </span>
                  </div>
                  <div className="px-1 pt-2 pb-1">
                    <div className="font-display font-semibold text-[15px] leading-tight text-[#2a1d15] line-clamp-2 min-h-[36px]">
                      {item.name}
                    </div>
                    <div className="flex items-center justify-between text-[10.5px] text-[#8a786b] mt-1 tabular-nums">
                      <span className="inline-flex items-center gap-0.5">
                        <Calendar className="w-2.5 h-2.5" aria-hidden="true" />
                        {item.soldToday} terjual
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
              <span className="w-7 h-7 rounded-full bg-[#2e1f17] text-[#fbf1e6] grid place-items-center">
                <Bell className="w-3.5 h-3.5" aria-hidden="true" />
              </span>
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
                      active ? 'text-[#a0673f]' : 'text-[#8a786b] hover:text-[#2a1d15]'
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
              {filteredLogs.map((log, i) => (
                <motion.div
                  key={log.id}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: i * 0.05 }}
                  className="bg-white rounded-2xl p-2.5 shadow-[0_6px_16px_-12px_rgba(0,0,0,0.28)] flex items-start gap-2.5"
                >
                  <span className="w-8 h-8 rounded-full bg-[#f3e2cc] text-[#7a4a2b] grid place-items-center shrink-0">
                    <ShieldAlert className="w-4 h-4" aria-hidden="true" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-medium text-[#2a1d15] leading-snug">{log.detail}</p>
                    <div className="flex items-center justify-between text-[10.5px] text-[#8a786b] mt-1">
                      <span>{log.actor}</span>
                      <span>{log.time}</span>
                    </div>
                  </div>
                </motion.div>
              ))}
            </div>
          </motion.section>
        </div>
      </div>
    </div>
  );
};
