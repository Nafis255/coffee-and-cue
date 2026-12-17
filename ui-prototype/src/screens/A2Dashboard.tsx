import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  TrendingUp,
  ShoppingBag,
  Timer,
  AlertTriangle,
  ShieldAlert,
  ArrowUpRight,
  Download,
  ChefHat,
  PackageOpen,
  CheckCircle2,
} from 'lucide-react';
import {
  DEMO_ACTIVITY_LOGS,
  DEMO_INGREDIENTS,
  DEMO_MENU_ITEMS,
  HEATMAP_DAYS,
  HEATMAP_SLOTS,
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
import { AnimatedRupiah, EASE_OUT_EXPO, SPRING_SNAPPY } from '../components/MotionPrimitives';

interface A2DashboardProps {
  recipes: Record<string, RecipeLine[]>;
  menuPrices: Record<string, number>;
  tables: PlayTable[];
  onEditRecipe: (menuId: string) => void;
  onNavigate: (screen: ScreenId) => void;
}

export const A2Dashboard: React.FC<A2DashboardProps> = ({
  recipes,
  menuPrices,
  tables,
  onEditRecipe,
  onNavigate,
}) => {
  const [trendRange, setTrendRange] = useState<'7d' | '14d'>('14d');
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(REVENUE_TREND_14D.length - 1);
  const [logFilter, setLogFilter] = useState<
    'all' | 'void_item' | 'discount' | 'stock_opname' | 'cash_variance'
  >('all');
  const [exportSuccess, setExportSuccess] = useState<string | null>(null);

  const trendData = trendRange === '7d' ? REVENUE_TREND_14D.slice(-7) : REVENUE_TREND_14D;
  const maxDayTotal = Math.max(...trendData.map((d) => d.fnbRevenue + d.tableRevenue));

  const todayPoint = REVENUE_TREND_14D[REVENUE_TREND_14D.length - 1];
  const lastWeekPoint = REVENUE_TREND_14D[REVENUE_TREND_14D.length - 8];
  const todayTotal = todayPoint.fnbRevenue + todayPoint.tableRevenue;
  const lastWeekTotal = lastWeekPoint.fnbRevenue + lastWeekPoint.tableRevenue;
  const growthPct = ((todayTotal - lastWeekTotal) / lastWeekTotal) * 100;
  const avgOrder = Math.round(todayTotal / todayPoint.ordersCount);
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

  const filteredLogs = DEMO_ACTIVITY_LOGS.filter(
    (l) => logFilter === 'all' || l.action === logFilter
  );

  const handleExport = (fmt: 'CSV' | 'PDF') => {
    setExportSuccess(`Laporan ${fmt} hari operasional 29 Nov 2026 siap diunduh.`);
    setTimeout(() => setExportSuccess(null), 2600);
  };

  const activePoint =
    hoveredIdx != null && trendData[hoveredIdx]
      ? trendData[hoveredIdx]
      : trendData[trendData.length - 1];

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl sm:text-4xl font-bold text-parchment-50 tracking-tight">
            Dashboard Pemilik
          </h1>
          <p className="text-xs sm:text-sm text-ink-primary/70 mt-1.5">
            Data operasional 90 hari Coffee &amp; Cue Makassar · Batas hari 06.00 WITA · Pembanding minggu lalu
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <AnimatePresence>
            {exportSuccess && (
              <motion.span
                role="status"
                aria-live="polite"
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-full bg-felt-600/40 text-felt-400 text-xs font-bold border border-felt-400/35"
              >
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                {exportSuccess}
              </motion.span>
            )}
          </AnimatePresence>
          <motion.button
            type="button"
            whileTap={{ scale: 0.97 }}
            onClick={() => handleExport('CSV')}
            className="min-h-[44px] px-4 py-2 rounded-full glass-dark-subtle text-xs font-bold text-ink-primary hover:border-caramel-400/50 inline-flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Ekspor CSV</span>
          </motion.button>
          <motion.button
            type="button"
            whileTap={{ scale: 0.97 }}
            onClick={() => handleExport('PDF')}
            className="min-h-[44px] px-4 py-2 rounded-full bg-caramel-400 text-ink-on-accent text-xs font-extrabold hover:bg-caramel-300 inline-flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Laporan PDF</span>
          </motion.button>
        </div>
      </div>

      {/* 4 KPI Cards */}
      <div className="grid sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.36, ease: EASE_OUT_EXPO }}
          className="rounded-[1.6rem] glass-caramel p-5 flex flex-col justify-between"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold uppercase tracking-wider text-caramel-300">
              Omzet Hari Ini
            </span>
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-felt-600/55 text-felt-400 border border-felt-400/30 text-xs font-extrabold font-mono tabular-nums">
              <TrendingUp className="w-3 h-3 shrink-0" aria-hidden="true" />+{growthPct.toFixed(1).replace('.', ',')}%
            </span>
          </div>
          <div className="mt-3">
            <AnimatedRupiah
              value={todayTotal}
              className="font-mono font-black text-xl 2xl:text-2xl tracking-tight text-parchment-50 whitespace-nowrap block tabular-nums"
            />
            <div className="text-xs text-ink-primary/75 mt-1 font-mono tabular-nums">
              vs Minggu lalu ({formatRp(lastWeekTotal)})
            </div>
          </div>
          <div className="mt-4 space-y-1.5">
            <div className="h-2 rounded-full bg-roast-950/50 overflow-hidden flex">
              <motion.div
                initial={{ scaleX: 0 }}
                animate={{ scaleX: 1 }}
                transition={{ duration: 0.55, ease: EASE_OUT_EXPO }}
                style={{ width: `${fnbSharePct}%`, transformOrigin: 'left' }}
                className="bg-caramel-400"
              />
              <motion.div
                initial={{ scaleX: 0 }}
                animate={{ scaleX: 1 }}
                transition={{ duration: 0.55, delay: 0.08, ease: EASE_OUT_EXPO }}
                style={{ width: `${tableSharePct}%`, transformOrigin: 'left' }}
                className="bg-felt-400"
              />
            </div>
            <div className="flex justify-between text-xs text-ink-primary/80 tabular-nums">
              <span>F&amp;B {fnbSharePct}%</span>
              <span>Meja Biliar {tableSharePct}%</span>
            </div>
          </div>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.36, delay: 0.05, ease: EASE_OUT_EXPO }}
          className="rounded-[1.6rem] surface-card p-5 flex flex-col justify-between"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-ink-primary/65">
              Transaksi &amp; Basket
            </span>
            <div className="w-9 h-9 rounded-xl bg-caramel-400/15 text-caramel-400 flex items-center justify-center">
              <ShoppingBag className="w-4 h-4" aria-hidden="true" />
            </div>
          </div>
          <div className="mt-3">
            <div className="font-mono font-black text-2xl sm:text-3xl text-parchment-50 tabular-nums">
              {todayPoint.ordersCount}{' '}
              <span className="text-sm font-sans font-bold text-ink-primary/55">pesanan</span>
            </div>
            <div className="text-xs text-ink-primary/75 mt-1 tabular-nums">
              Rata-rata: <strong className="font-mono text-caramel-300">{formatRp(avgOrder)}</strong>
            </div>
          </div>
          <div className="mt-3 text-xs font-semibold text-caramel-300 bg-parchment-50/5 border border-border-subtle px-3 py-1 rounded-full inline-block w-fit font-mono tabular-nums">
            Est. PBJT bulan ini: Rp22,8 jt
          </div>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.36, delay: 0.1, ease: EASE_OUT_EXPO }}
          className="rounded-[1.6rem] surface-card p-5 flex flex-col justify-between"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-ink-primary/65">
              Okupansi Biliar
            </span>
            <div className="w-9 h-9 rounded-xl bg-felt-600/40 text-felt-400 flex items-center justify-center">
              <Timer className="w-4 h-4" aria-hidden="true" />
            </div>
          </div>
          <div className="mt-3">
            <div className="font-mono font-black text-2xl sm:text-3xl text-parchment-50 tabular-nums">
              76,4%
            </div>
            <div className="text-xs text-ink-primary/75 mt-1">
              <strong className="text-felt-400">{runningTablesCount} dari 8 meja</strong> aktif sekarang
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('K4')}
            className="mt-2 min-h-[44px] text-xs font-bold text-caramel-400 hover:text-caramel-300 inline-flex items-center gap-1 transition-colors cursor-pointer w-fit"
          >
            <span>Buka Denah Meja</span>
            <ArrowUpRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          </button>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.36, delay: 0.15, ease: EASE_OUT_EXPO }}
          className="rounded-[1.6rem] surface-card border-amber-400/35 p-5 flex flex-col justify-between"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-amber-300">
              Perhatian Pemilik
            </span>
            <div className="w-9 h-9 rounded-xl bg-amber-400/20 text-amber-300 flex items-center justify-center">
              <AlertTriangle className="w-4 h-4" aria-hidden="true" />
            </div>
          </div>
          <div className="mt-3 space-y-1">
            <div className="font-display font-bold text-xl text-parchment-50 tabular-nums">
              {lowStockIngredients.length} Bahan Menipis
            </div>
            <div className="text-xs font-semibold text-rose-400">
              2 pembatalan / selisih kas tercatat hari ini
            </div>
          </div>
          <div className="mt-3 text-xs font-bold text-amber-300/90">
            Biji Kopi Toraja sisa 1.450 g (min 2.000 g)
          </div>
        </motion.div>
      </div>

      {/* Charts Row */}
      <div className="grid lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7 rounded-[1.75rem] surface-card p-5 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="font-display font-bold text-lg text-parchment-50">
                Tren Omzet: F&amp;B vs Sewa Meja
              </h2>
              <p className="text-xs text-ink-primary/65 mt-0.5">
                Arahkan kursor atau pilih batang untuk rincian harian
              </p>
            </div>

            <div className="inline-flex rounded-full glass-dark-subtle p-1 text-xs font-bold">
              {(
                [
                  { id: '7d', label: '7 Hari', lastIdx: 6 },
                  { id: '14d', label: '14 Hari', lastIdx: 13 },
                ] as const
              ).map((r) => {
                const active = trendRange === r.id;
                return (
                  <button
                    key={r.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      setTrendRange(r.id);
                      setHoveredIdx(r.lastIdx);
                    }}
                    className={`relative min-h-[44px] px-4 py-2 rounded-full transition-colors cursor-pointer ${
                      active ? 'text-ink-on-accent' : 'text-ink-primary/70 hover:text-parchment-50'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="a2-range-pill"
                        transition={SPRING_SNAPPY}
                        className="absolute inset-0 rounded-full bg-caramel-400"
                      />
                    )}
                    <span className="relative z-10">{r.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="p-3.5 rounded-2xl glass-dark-subtle flex flex-wrap items-center justify-between gap-3 text-xs tabular-nums">
            <div className="font-bold text-parchment-50">
              {activePoint.dayName}, {activePoint.dateLabel} 2026{' '}
              {activePoint.isWeekend && (
                <span className="ml-1.5 px-2.5 py-0.5 rounded-full bg-caramel-400 text-ink-on-accent text-xs font-extrabold">
                  Akhir Pekan
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-4">
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-caramel-400" aria-hidden="true" />
                F&amp;B: <strong className="font-mono">{formatRp(activePoint.fnbRevenue)}</strong>
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-felt-400" aria-hidden="true" />
                Meja: <strong className="font-mono">{formatRp(activePoint.tableRevenue)}</strong>
              </span>
              <span className="font-mono font-extrabold text-caramel-300">
                Total: {formatRp(activePoint.fnbRevenue + activePoint.tableRevenue)}
              </span>
            </div>
          </div>

          <div className="h-56 flex items-end gap-1.5 sm:gap-2.5 pt-4">
            {trendData.map((d, idx) => {
              const total = d.fnbRevenue + d.tableRevenue;
              const totalHeightPct = Math.max(10, (total / maxDayTotal) * 100);
              const fnbPct = (d.fnbRevenue / total) * 100;
              const tablePct = 100 - fnbPct;
              const isSelected = hoveredIdx === idx;

              return (
                <button
                  key={`${trendRange}-${d.dateLabel}`}
                  type="button"
                  aria-pressed={isSelected}
                  aria-label={`${d.dayName} ${d.dateLabel}: Total ${formatRp(total)}, F&B ${formatRp(d.fnbRevenue)}, Meja ${formatRp(d.tableRevenue)}`}
                  onMouseEnter={() => setHoveredIdx(idx)}
                  onFocus={() => setHoveredIdx(idx)}
                  onClick={() => setHoveredIdx(idx)}
                  className="flex-1 h-full flex flex-col items-center justify-end gap-1.5 cursor-pointer group rounded-lg"
                >
                  <motion.div
                    initial={{ scaleY: 0 }}
                    animate={{ scaleY: 1 }}
                    transition={{ duration: 0.42, delay: idx * 0.02, ease: EASE_OUT_EXPO }}
                    style={{ height: `${totalHeightPct}%`, transformOrigin: 'bottom' }}
                    className={`w-full max-w-[36px] rounded-t-xl overflow-hidden flex flex-col justify-end transition-opacity border ${
                      isSelected
                        ? 'border-parchment-50 ring-2 ring-caramel-400/50 opacity-100'
                        : 'border-transparent opacity-80 group-hover:opacity-100'
                    }`}
                  >
                    <div style={{ height: `${tablePct}%` }} className="w-full bg-felt-400" />
                    <div style={{ height: `${fnbPct}%` }} className="w-full bg-caramel-400" />
                  </motion.div>
                  <div className="text-center leading-tight">
                    <div
                      className={`text-xs font-bold ${
                        d.isWeekend ? 'text-caramel-400' : 'text-ink-primary/65'
                      }`}
                    >
                      {d.dayName}
                    </div>
                    <div className="text-xs font-mono text-ink-primary/45 hidden sm:block tabular-nums">
                      {d.dateLabel.split(' ')[0]}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Occupancy Heatmap */}
        <div className="lg:col-span-5 rounded-[1.75rem] surface-card p-5 sm:p-6 flex flex-col justify-between space-y-4">
          <div>
            <h2 className="font-display font-bold text-lg text-parchment-50">
              Heatmap Jam Ramai &amp; Okupansi
            </h2>
            <p className="text-xs text-ink-primary/65 mt-0.5">
              Persentase meja terpakai per slot 2 jam (10.00-02.00 WITA)
            </p>
          </div>

          <div className="space-y-1.5 overflow-x-auto">
            <div className="min-w-[320px] space-y-1.5">
              <div className="grid grid-cols-9 gap-1 text-xs font-mono font-bold text-ink-primary/55 text-center">
                <div />
                {HEATMAP_SLOTS.map((slot) => (
                  <div key={slot}>{slot}</div>
                ))}
              </div>

              {HEATMAP_DAYS.map((row) => (
                <div key={row.day} className="grid grid-cols-9 gap-1 items-center">
                  <div className="text-xs font-bold text-ink-primary/80">{row.day}</div>
                  {row.values.map((val, idx) => {
                    let bg = 'bg-parchment-50/5 text-ink-primary/55';
                    if (val >= 90) bg = 'bg-caramel-400 text-ink-on-accent';
                    else if (val >= 70) bg = 'bg-caramel-600 text-parchment-50';
                    else if (val >= 45) bg = 'bg-roast-600 text-caramel-300';
                    return (
                      <div
                        key={idx}
                        title={`${row.day} ${HEATMAP_SLOTS[idx]} WITA: ${val}% okupansi`}
                        className={`h-8 rounded-lg flex items-center justify-center font-mono text-xs font-bold tabular-nums border border-transparent hover:border-caramel-300 transition-colors ${bg}`}
                      >
                        {val}
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-primary/70 pt-2 border-t border-border-subtle">
            <span>
              Puncak: <strong className="text-caramel-300">Jum-Sab 18.00-00.00</strong>
            </span>
            <div className="flex items-center gap-1.5">
              <span>Sepi</span>
              <span className="w-3 h-3 rounded-xs bg-parchment-50/10" aria-hidden="true" />
              <span className="w-3 h-3 rounded-xs bg-roast-600" aria-hidden="true" />
              <span className="w-3 h-3 rounded-xs bg-caramel-600" aria-hidden="true" />
              <span className="w-3 h-3 rounded-xs bg-caramel-400" aria-hidden="true" />
              <span>Penuh</span>
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Row */}
      <div className="grid lg:grid-cols-12 gap-5">
        {/* Menu Margin Table */}
        <div className="lg:col-span-7 rounded-[1.75rem] surface-card p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display font-bold text-lg text-parchment-50">
                Margin &amp; HPP Menu (Terendah Dulu)
              </h2>
              <p className="text-xs text-ink-primary/65 mt-0.5">
                Tersinkron langsung dengan Editor Resep &amp; HPP.
              </p>
            </div>
            <motion.button
              type="button"
              whileTap={{ scale: 0.97 }}
              onClick={() => onEditRecipe(menuAnalytics[0].id)}
              className="min-h-[44px] px-4 py-2 rounded-full bg-caramel-400 text-ink-on-accent text-xs font-extrabold hover:bg-caramel-300 transition-colors inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
            >
              <ChefHat className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Buka Editor Resep</span>
            </motion.button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-border-subtle text-ink-primary/60 text-left">
                  <th scope="col" className="py-2.5 pr-3 font-bold">Menu</th>
                  <th scope="col" className="py-2.5 px-2 font-bold text-right">Terjual</th>
                  <th scope="col" className="py-2.5 px-2 font-bold text-right">Harga</th>
                  <th scope="col" className="py-2.5 px-2 font-bold text-right">HPP</th>
                  <th scope="col" className="py-2.5 px-2 font-bold text-right">Margin</th>
                  <th scope="col" className="py-2.5 pl-2 font-bold text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-subtle tabular-nums">
                {menuAnalytics.slice(0, 7).map((item) => {
                  const isLow = item.marginPct < 55;
                  const isMid = item.marginPct >= 55 && item.marginPct < 68;
                  return (
                    <tr key={item.id} className="hover:bg-parchment-50/5 transition-colors">
                      <td className="py-2.5 pr-3">
                        <div className="flex items-center gap-2.5">
                          <img
                            src={item.image}
                            alt={item.name}
                            className="w-9 h-9 rounded-lg object-cover border border-border-subtle shrink-0"
                          />
                          <div>
                            <div className="font-bold text-parchment-50">{item.name}</div>
                            <div className="text-xs text-ink-primary/55">{item.category}</div>
                          </div>
                        </div>
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono tabular-nums">{item.soldToday}x</td>
                      <td className="py-2.5 px-2 text-right font-mono tabular-nums">{formatRp(item.price)}</td>
                      <td className="py-2.5 px-2 text-right font-mono tabular-nums text-ink-primary/80">
                        {formatRp(item.hpp)}
                      </td>
                      <td className="py-2.5 px-2 text-right">
                        <span
                          className={`inline-block font-mono tabular-nums font-extrabold px-2.5 py-0.5 rounded-full ${
                            isLow
                              ? 'bg-rose-500/20 text-rose-300'
                              : isMid
                                ? 'bg-amber-400/20 text-amber-300'
                                : 'bg-felt-600/45 text-felt-400'
                          }`}
                        >
                          {item.marginPct.toFixed(1).replace('.', ',')}%
                        </span>
                      </td>
                      <td className="py-1.5 pl-2 text-right">
                        <button
                          type="button"
                          onClick={() => onEditRecipe(item.id)}
                          className="min-h-[44px] px-3 rounded-lg text-xs font-bold text-caramel-400 hover:text-caramel-300 hover:bg-parchment-50/5 underline inline-flex items-center justify-center transition-colors cursor-pointer"
                        >
                          Resep
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        <div className="lg:col-span-5 space-y-5">
          {/* Low Stock Alerts */}
          <div className="rounded-[1.75rem] surface-card p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display font-bold text-base text-parchment-50 flex items-center gap-2">
                <PackageOpen className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
                <span>Peringatan Stok Menipis ({lowStockIngredients.length})</span>
              </h2>
              <span className="text-xs font-bold text-amber-300 bg-amber-400/15 border border-amber-400/30 px-2.5 py-0.5 rounded-full whitespace-nowrap shrink-0">
                Di bawah minimum
              </span>
            </div>

            <div className="space-y-2.5">
              {lowStockIngredients.map((ing) => {
                const ratio = Math.min(100, Math.round((ing.stockBalance / ing.minStock) * 100));
                return (
                  <div key={ing.id} className="p-3 rounded-2xl glass-dark-subtle space-y-1.5">
                    <div className="flex justify-between gap-2 text-xs font-bold">
                      <span className="text-parchment-50">{ing.name}</span>
                      <span className="font-mono text-amber-300 tabular-nums text-right">
                        {formatNumber(ing.stockBalance)} / {formatNumber(ing.minStock)} {ing.baseUnit}
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-parchment-50/10 overflow-hidden">
                      <div style={{ width: `${ratio}%` }} className="h-full bg-amber-400 rounded-full" />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Audit Logs */}
          <div className="rounded-[1.75rem] surface-card p-5 space-y-3">
            <h2 className="font-display font-bold text-base text-parchment-50 flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0" aria-hidden="true" />
              <span>Log Aktivitas Sensitif (Permanen)</span>
            </h2>

            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { id: 'all', label: 'Semua' },
                  { id: 'discount', label: 'Diskon' },
                  { id: 'void_item', label: 'Batal Item' },
                  { id: 'stock_opname', label: 'Opname' },
                  { id: 'cash_variance', label: 'Selisih Kas' },
                ] as const
              ).map((f) => {
                const active = logFilter === f.id;
                return (
                  <button
                    key={f.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setLogFilter(f.id)}
                    className={`relative min-h-[44px] px-3.5 py-2 rounded-full text-xs font-bold transition-colors cursor-pointer ${
                      active ? 'text-ink-on-accent' : 'text-ink-primary/75 hover:text-parchment-50'
                    }`}
                  >
                    {active ? (
                      <motion.span
                        layoutId="a2-log-pill"
                        transition={SPRING_SNAPPY}
                        className="absolute inset-0 rounded-full bg-caramel-400"
                      />
                    ) : (
                      <span className="absolute inset-0 rounded-full bg-parchment-50/5 border border-border-subtle" />
                    )}
                    <span className="relative z-10">{f.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="space-y-2.5 max-h-[280px] overflow-y-auto pr-1">
              <AnimatePresence mode="popLayout" initial={false}>
                {filteredLogs.map((log) => (
                  <motion.div
                    layout
                    key={log.id}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                    transition={SPRING_SNAPPY}
                    className="p-3 rounded-2xl glass-dark-subtle space-y-1 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`font-extrabold text-xs px-2.5 py-0.5 rounded-full ${
                          log.severity === 'danger'
                            ? 'bg-rose-500/20 text-rose-300'
                            : log.severity === 'warning'
                              ? 'bg-amber-400/20 text-amber-300'
                              : 'bg-felt-600/45 text-felt-400'
                        }`}
                      >
                        {log.actionLabel}
                      </span>
                      <span className="font-mono text-xs text-ink-primary/55 tabular-nums">{log.time}</span>
                    </div>
                    <div className="font-bold text-parchment-50">{log.detail}</div>
                    <div className="text-xs text-ink-primary/75">
                      Alasan: <em>&ldquo;{log.reason}&rdquo;</em>
                    </div>
                    <div className="text-xs text-ink-primary/60 font-semibold">
                      Pelaku: {log.actor}
                      {log.approver ? ` · Disetujui: ${log.approver}` : ''}
                    </div>
                  </motion.div>
                ))}
              </AnimatePresence>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
