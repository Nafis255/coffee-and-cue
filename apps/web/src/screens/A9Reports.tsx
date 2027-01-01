import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  BarChart3,
  FileSpreadsheet,
  Printer,
  RefreshCw,
} from 'lucide-react';
import {
  api,
  formatRp,
  type ApiMenuReportRow,
  type ApiMonthlyTaxRow,
  type ApiReportSummary,
  type ApiSalesTrendPoint,
  type ApiShiftReportDetail,
  type ApiShiftSummary,
  type ApiTableHeatmapCell,
  type ApiTableReportRow,
} from '../lib/api.js';
import { A9PrintReport } from '../components/A9PrintReport.js';
import { FeedbackBanner } from '../components/FeedbackBanner.js';
import { useRealtimeRefresh } from '../lib/useRealtimeEvents.js';

type ReportTab = 'sales' | 'menu' | 'tables' | 'shifts' | 'tax';

const DAY_LABELS = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
const HEATMAP_HOURS = [10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 0, 1];
const PAYMENT_LABELS: Record<string, string> = {
  cash: 'Tunai',
  qris: 'QRIS',
  debit: 'Kartu Debit',
  transfer: 'Transfer Bank',
};

function todayOpDay(): string {
  const shifted = new Date(Date.now() + 2 * 60 * 60 * 1000);
  return `${shifted.getUTCFullYear()}-${String(shifted.getUTCMonth() + 1).padStart(2, '0')}-${String(shifted.getUTCDate()).padStart(2, '0')}`;
}

function addDays(dateKey: string, delta: number): string {
  const [y = 2026, m = 1, d = 1] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + delta));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

export const A9Reports: React.FC = () => {
  const defaultTo = useMemo(() => todayOpDay(), []);
  const defaultFrom = useMemo(() => addDays(defaultTo, -13), [defaultTo]);

  const [tab, setTab] = useState<ReportTab>('sales');
  const [from, setFrom] = useState(defaultFrom);
  const [to, setTo] = useState(defaultTo);
  const [granularity, setGranularity] = useState<'day' | 'week' | 'month'>('day');
  const [taxYear, setTaxYear] = useState<number>(() => Number(defaultTo.slice(0, 4)));

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [summary, setSummary] = useState<ApiReportSummary | null>(null);
  const [trend, setTrend] = useState<ApiSalesTrendPoint[]>([]);
  const [orderHeatmap, setOrderHeatmap] = useState<
    Array<{ dayOfWeek: number; hour: number; orderCount: number; revenue: number }>
  >([]);
  const [menuRows, setMenuRows] = useState<ApiMenuReportRow[]>([]);
  const [menuTotals, setMenuTotals] = useState({ qty: 0, revenue: 0, hpp: 0, profit: 0, marginPct: 0 });
  const [tableRows, setTableRows] = useState<ApiTableReportRow[]>([]);
  const [heatmap, setHeatmap] = useState<ApiTableHeatmapCell[]>([]);
  const [shiftsList, setShiftsList] = useState<ApiShiftSummary[]>([]);
  const [selectedShiftId, setSelectedShiftId] = useState<string>('');
  const [shiftDetail, setShiftDetail] = useState<ApiShiftReportDetail | null>(null);
  const [taxMonths, setTaxMonths] = useState<ApiMonthlyTaxRow[]>([]);
  const [taxAnnual, setTaxAnnual] = useState<Omit<ApiMonthlyTaxRow, 'month' | 'label'> | null>(null);
  const [didAutoSnap, setDidAutoSnap] = useState(false);
  const [outletMeta, setOutletMeta] = useState({
    name: 'Coffee & Cue Makassar',
    address: 'Jl. Penghibur No. 48, Losari, Makassar',
    dayStartHour: 6,
  });

  useEffect(() => {
    void api
      .getSettings()
      .then((res) => {
        const s = res.settings;
        const name =
          (typeof s.outlet_name === 'string' && s.outlet_name.trim()) ||
          (typeof s.store_name === 'string' && s.store_name.trim()) ||
          'Coffee & Cue Makassar';
        const address =
          (typeof s.outlet_address === 'string' && s.outlet_address.trim()) ||
          (typeof s.store_address === 'string' && s.store_address.trim()) ||
          'Jl. Penghibur No. 48, Losari, Makassar';
        const dayStartHour =
          typeof s.day_start_hour === 'number' && Number.isInteger(s.day_start_hour)
            ? s.day_start_hour
            : 6;
        setOutletMeta({ name, address, dayStartHour });
      })
      .catch(() => {});
  }, []);
  const [hoveredTip, setHoveredTip] = useState<{
    x: number;
    y: number;
    title: string;
    primary: string;
    secondary?: string;
  } | null>(null);

  const showTip = useCallback(
    (el: HTMLElement, title: string, primary: string, secondary?: string) => {
      const rect = el.getBoundingClientRect();
      const clampedX = Math.max(
        115,
        Math.min(window.innerWidth - 115, rect.left + rect.width / 2)
      );
      setHoveredTip({
        x: clampedX,
        y: Math.max(16, rect.top - 8),
        title,
        primary,
        secondary,
      });
    },
    []
  );

  useEffect(() => {
    setHoveredTip(null);
  }, [tab]);

  const loadActiveTab = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      if (tab === 'sales') {
        const [sRes, tRes] = await Promise.all([
          api.getReportSummary(from, to),
          api.getReportSalesTrend(from, to, granularity),
        ]);
        if (!didAutoSnap && sRes.orderCount === 0) {
          setDidAutoSnap(true);
          const latest = await api.getOrders({ status: 'paid', limit: 1 });
          const latestCreated = latest.orders[0]?.createdAt;
          if (latestCreated) {
            const shifted = new Date(new Date(latestCreated).getTime() + 2 * 60 * 60 * 1000);
            const latestKey = `${shifted.getUTCFullYear()}-${String(shifted.getUTCMonth() + 1).padStart(2, '0')}-${String(shifted.getUTCDate()).padStart(2, '0')}`;
            setTo(latestKey);
            setFrom(addDays(latestKey, -13));
            return;
          }
        }
        setDidAutoSnap(true);
        setSummary(sRes);
        setTrend(tRes.series);
        setOrderHeatmap(tRes.orderHeatmap ?? []);
      } else if (tab === 'menu') {
        const mRes = await api.getReportMenu(from, to);
        setMenuRows(mRes.items);
        setMenuTotals(mRes.totals);
      } else if (tab === 'tables') {
        const tbRes = await api.getReportTables(from, to);
        setTableRows(tbRes.tables);
        setHeatmap(tbRes.heatmap);
      } else if (tab === 'shifts') {
        const listRes = await api.getReportShifts({ from, to, limit: 100 });
        setShiftsList(listRes.shifts);
        setSelectedShiftId((prev) =>
          prev && listRes.shifts.some((s) => s.id === prev)
            ? prev
            : (listRes.shifts[0]?.id ?? '')
        );
      } else if (tab === 'tax') {
        const taxRes = await api.getReportMonthlyTax(taxYear);
        setTaxMonths(taxRes.months);
        setTaxAnnual(taxRes.annualTotals);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat laporan');
    } finally {
      setLoading(false);
    }
  }, [tab, from, to, granularity, taxYear, didAutoSnap]);

  useEffect(() => {
    void loadActiveTab();
  }, [loadActiveTab]);

  useRealtimeRefresh(['order.updated', 'table.updated'], loadActiveTab, true, 1200);

  // Separate effect for shift detail so selecting a shift never re-fetches the whole shift list
  useEffect(() => {
    if (tab !== 'shifts') return;
    if (!selectedShiftId) {
      setShiftDetail(null);
      return;
    }
    let active = true;
    void api
      .getReportShiftDetail(selectedShiftId)
      .then((det) => {
        if (active) setShiftDetail(det);
      })
      .catch((err) => {
        if (active) {
          setError(err instanceof Error ? err.message : 'Gagal memuat rincian shift');
        }
      });
    return () => {
      active = false;
    };
  }, [tab, selectedShiftId]);

  const applyDatePreset = (preset: 'today' | '7d' | '30d' | 'month') => {
    const today = todayOpDay();
    setDidAutoSnap(true);
    if (preset === 'today') {
      setFrom(today);
      setTo(today);
    } else if (preset === '7d') {
      setFrom(addDays(today, -6));
      setTo(today);
    } else if (preset === '30d') {
      setFrom(addDays(today, -29));
      setTo(today);
    } else {
      setFrom(`${today.slice(0, 7)}-01`);
      setTo(today);
    }
  };

  const taxYearOptions = useMemo(() => {
    const currentYear = Number(defaultTo.slice(0, 4)) || 2026;
    return [currentYear - 2, currentYear - 1, currentYear, currentYear + 1];
  }, [defaultTo]);

  const handleExportCsv = async () => {
    try {
      if (tab === 'sales') {
        await api.downloadCsv(
          `/api/v1/reports/sales-trend?from=${from}&to=${to}&granularity=${granularity}&format=csv`,
          `tren-penjualan-${from}-${to}.csv`
        );
      } else if (tab === 'menu') {
        await api.downloadCsv(
          `/api/v1/reports/menu?from=${from}&to=${to}&format=csv`,
          `laporan-menu-${from}-${to}.csv`
        );
      } else if (tab === 'tables') {
        await api.downloadCsv(
          `/api/v1/reports/tables?from=${from}&to=${to}&format=csv`,
          `laporan-meja-${from}-${to}.csv`
        );
      } else if (tab === 'shifts' && selectedShiftId) {
        await api.downloadCsv(
          `/api/v1/reports/shifts/${selectedShiftId}?format=csv`,
          `laporan-shift-${selectedShiftId.slice(0, 8)}.csv`
        );
      } else if (tab === 'tax') {
        await api.downloadCsv(
          `/api/v1/reports/monthly-tax?year=${taxYear}&format=csv`,
          `rekap-pajak-${taxYear}.csv`
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengekspor CSV');
    }
  };

  const heatmapLookup = useMemo(() => {
    const map = new Map<string, number>();
    let maxVal = 1;
    for (const c of heatmap) {
      map.set(`${c.dayOfWeek}-${c.hour}`, c.occupiedMinutes);
      if (c.occupiedMinutes > maxVal) maxVal = c.occupiedMinutes;
    }
    return { map, maxVal };
  }, [heatmap]);

  const orderHeatmapLookup = useMemo(() => {
    const map = new Map<string, { count: number; revenue: number }>();
    let maxVal = 1;
    for (const c of orderHeatmap) {
      map.set(`${c.dayOfWeek}-${c.hour}`, { count: c.orderCount, revenue: c.revenue });
      if (c.orderCount > maxVal) maxVal = c.orderCount;
    }
    return { map, maxVal };
  }, [orderHeatmap]);

  const maxTrendVal = Math.max(1, ...trend.map((t) => t.revenue));

  return (
    <>
      <A9PrintReport
        tab={tab}
        from={from}
        to={to}
        taxYear={taxYear}
        outletName={outletMeta.name}
        outletAddress={outletMeta.address}
        dayStartHour={outletMeta.dayStartHour}
        summary={summary}
        trend={trend}
        orderHeatmap={orderHeatmap}
        menuRows={menuRows}
        menuTotals={menuTotals}
        tableRows={tableRows}
        tableHeatmap={heatmap}
        shiftDetail={shiftDetail}
        taxMonths={taxMonths}
        taxAnnual={taxAnnual}
      />

      <div className="space-y-4 print-hide">
        <div className="admin-hero p-5 sm:px-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="text-[11px] uppercase tracking-[0.14em] text-[#e3bd8f]/85 font-semibold">
            Laporan &amp; Ekspor (Hari Operasional {String(outletMeta.dayStartHour).padStart(2, '0')}.00 WITA)
          </div>
          <h1 className="font-display text-3xl font-semibold text-[#fbf1e6] mt-0.5">
            Analitik Penjualan, Meja &amp; Pajak PBJT
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2 print-hide">
          <button
            type="button"
            onClick={() => void handleExportCsv()}
            className="min-h-[38px] px-4 rounded-full text-xs font-semibold text-[#3b1a08] inline-flex items-center gap-1.5 cursor-pointer"
            style={{ background: 'linear-gradient(180deg, #e0a96d, #c9864a)' }}
          >
            <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Ekspor CSV</span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="min-h-[38px] px-3.5 rounded-full text-xs font-medium text-[#faecdc]/90 border border-white/15 hover:bg-white/10 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5 text-[#e3bd8f]" aria-hidden="true" />
            <span>Cetak / PDF</span>
          </button>
          <button
            type="button"
            onClick={() => void loadActiveTab()}
            aria-label="Muat ulang laporan"
            className="w-9 h-9 rounded-full border border-white/15 hover:bg-white/10 grid place-items-center text-[#faecdc] cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Tabs + Date Filters */}
      <div className="admin-card p-3.5 flex flex-wrap items-center justify-between gap-3 print-hide">
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              ['sales', 'Penjualan'],
              ['menu', 'Menu & HPP'],
              ['tables', 'Meja & Heatmap'],
              ['shifts', 'Rekonsiliasi Shift'],
              ['tax', 'Pajak PBJT Bulanan'],
            ] as Array<[ReportTab, string]>
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`px-3.5 py-2 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                tab === id
                  ? 'bg-[#2e1f17] text-[#fbf1e6]'
                  : 'bg-[#2a1d15]/[0.05] text-[#6a5546] hover:text-[#2a1d15]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          {tab === 'tax' ? (
            <label className="flex items-center gap-2 font-medium text-[#5e4d41]">
              <span>Tahun Pajak</span>
              <select
                value={taxYear}
                onChange={(e) => setTaxYear(Number(e.target.value))}
                className="rounded-full bg-white border border-[#2a1d15]/12 px-3.5 py-1.5 text-xs font-semibold text-[#2a1d15] tabular-nums"
              >
                {taxYearOptions.map((yr) => (
                  <option key={yr} value={yr}>
                    {yr}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <>
              <div className="inline-flex flex-wrap gap-1">
                {(
                  [
                    ['today', 'Hari Ini'],
                    ['7d', '7 Hari'],
                    ['30d', '30 Hari'],
                    ['month', 'Bulan Ini'],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => applyDatePreset(key)}
                    className="rounded-full bg-[#2a1d15]/[0.06] hover:bg-[#2a1d15]/12 px-2.5 py-1 text-[11px] font-semibold text-[#4a3a2f] cursor-pointer"
                  >
                    {label}
                  </button>
                ))}
              </div>
              <input
                type="date"
                aria-label="Tanggal mulai laporan"
                value={from}
                onChange={(e) => setFrom(e.target.value)}
                className="rounded-full bg-white border border-[#2a1d15]/12 px-3 py-1.5 text-xs font-semibold text-[#2a1d15] tabular-nums"
              />
              <span className="text-[#5e4d41]">s/d</span>
              <input
                type="date"
                aria-label="Tanggal akhir laporan"
                value={to}
                onChange={(e) => setTo(e.target.value)}
                className="rounded-full bg-white border border-[#2a1d15]/12 px-3 py-1.5 text-xs font-semibold text-[#2a1d15] tabular-nums"
              />
              {tab === 'sales' && (
                <select
                  value={granularity}
                  onChange={(e) => setGranularity(e.target.value as 'day' | 'week' | 'month')}
                  className="rounded-full bg-white border border-[#2a1d15]/12 px-3 py-1.5 text-xs font-semibold text-[#2a1d15]"
                >
                  <option value="day">Harian</option>
                  <option value="week">Mingguan</option>
                  <option value="month">Bulanan</option>
                </select>
              )}
              {tab === 'shifts' && shiftsList.length > 0 && (
                <select
                  value={selectedShiftId}
                  onChange={(e) => setSelectedShiftId(e.target.value)}
                  className="rounded-full bg-white border border-[#2a1d15]/12 px-3.5 py-1.5 text-xs font-semibold text-[#2a1d15] max-w-[320px]"
                >
                  {shiftsList.map((sh) => {
                    const opened = new Date(sh.openedAt);
                    const datePart = opened.toLocaleDateString('id-ID', {
                      day: '2-digit',
                      month: 'short',
                    });
                    const timePart = opened.toLocaleTimeString('id-ID', {
                      hour: '2-digit',
                      minute: '2-digit',
                    });
                    const statusLabel = sh.closedAt ? 'Tutup' : 'Aktif';
                    return (
                      <option key={sh.id} value={sh.id}>
                        {datePart} {timePart} · {sh.cashierName} ({statusLabel})
                      </option>
                    );
                  })}
                </select>
              )}
            </>
          )}
        </div>
      </div>

      {error && <FeedbackBanner tone="error" message={error} onDismiss={() => setError(null)} />}

      {/* TAB 1: SALES */}
      {tab === 'sales' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
            {[
              {
                label: 'Total Omzet',
                val: formatRp(summary?.revenue ?? 0),
                sub: `${summary?.orderCount ?? 0} pesanan · ${
                  summary?.comparison?.revenueDeltaPct !== null &&
                  summary?.comparison?.revenueDeltaPct !== undefined
                    ? `${summary.comparison.revenueDeltaPct >= 0 ? '+' : ''}${summary.comparison.revenueDeltaPct}% vs periode pembanding`
                    : 'Periode berjalan'
                }`,
              },
              {
                label: 'Rata-rata Nilai Pesanan',
                val: formatRp(summary?.avgOrderValue ?? 0),
                sub: `F&B ${formatRp(summary?.fnbRevenue ?? 0)} · Meja ${formatRp(summary?.tableRevenue ?? 0)}`,
              },
              { label: 'Laba Kotor (HPP)', val: formatRp(summary?.grossProfit ?? 0), sub: `Margin ${summary?.grossMarginPct ?? 0}%` },
              { label: 'Total PBJT + Service', val: formatRp((summary?.tax ?? 0) + (summary?.service ?? 0)), sub: `Dibatalkan: ${summary?.voidCount ?? 0} transaksi` },
            ].map((k) => (
              <div key={k.label} className="admin-card p-4">
                <div className="text-xs text-[#5e4d41] font-medium">{k.label}</div>
                <div className="text-xl font-semibold text-[#2a1d15] tabular-nums mt-1">{k.val}</div>
                <div className="text-[11px] text-[#7a4a2b] tabular-nums mt-1">{k.sub}</div>
              </div>
            ))}
          </div>

          {summary?.paymentBreakdown && summary.paymentBreakdown.length > 0 && (
            <div className="admin-card p-4 space-y-2.5">
              <div className="text-xs font-semibold text-[#2a1d15]">
                Rincian Metode Pembayaran ({from} s/d {to})
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 tabular-nums">
                {summary.paymentBreakdown.map((pm) => (
                  <div
                    key={pm.method}
                    className="rounded-2xl bg-white/80 border border-[#2a1d15]/10 px-3.5 py-2.5"
                  >
                    <div className="text-[11px] font-semibold text-[#5e4d41]">
                      {PAYMENT_LABELS[pm.method] ?? pm.method}
                    </div>
                    <div className="text-sm font-bold text-[#2a1d15] mt-0.5">
                      {formatRp(pm.amount)}
                    </div>
                    <div className="text-[10.5px] text-[#7a4a2b]">{pm.count} transaksi</div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="admin-card p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-[#2a1d15] inline-flex items-center gap-2">
                <BarChart3 className="w-4 h-4 text-[#a0673f]" aria-hidden="true" />
                <span>Tren Omzet ({from} s/d {to})</span>
              </h2>
              <span className="text-xs text-[#5e4d41] tabular-nums">{trend.length} periode</span>
            </div>
            <div className="flex gap-2.5 items-stretch">
              <div className="h-44 flex flex-col justify-between text-[10px] text-[#5e4d41] tabular-nums py-1 text-right shrink-0 w-20">
                <span>{formatRp(maxTrendVal)}</span>
                <span>{formatRp(Math.round(maxTrendVal / 2))}</span>
                <span>Rp 0</span>
              </div>
              <div
                className="flex-1 h-44 flex items-end gap-1.5 pt-4 border-l border-b border-[#2a1d15]/10 pl-2"
                onMouseLeave={() => setHoveredTip(null)}
              >
                {trend.map((pt) => {
                  const pct = Math.max(6, Math.round((pt.revenue / maxTrendVal) * 100));
                  return (
                    <div
                      key={pt.bucket}
                      tabIndex={0}
                      onClick={(e) =>
                        showTip(
                          e.currentTarget,
                          pt.bucket,
                          formatRp(pt.revenue),
                          `${pt.orderCount} pesanan · F&B ${formatRp(pt.fnbRevenue)} · Meja ${formatRp(pt.tableRevenue)}`
                        )
                      }
                      onMouseEnter={(e) =>
                        showTip(
                          e.currentTarget,
                          pt.bucket,
                          formatRp(pt.revenue),
                          `${pt.orderCount} pesanan · F&B ${formatRp(pt.fnbRevenue)} · Meja ${formatRp(pt.tableRevenue)}`
                        )
                      }
                      onFocus={(e) =>
                        showTip(
                          e.currentTarget,
                          pt.bucket,
                          formatRp(pt.revenue),
                          `${pt.orderCount} pesanan · F&B ${formatRp(pt.fnbRevenue)} · Meja ${formatRp(pt.tableRevenue)}`
                        )
                      }
                      onBlur={() => setHoveredTip(null)}
                      className="group flex-1 h-full flex flex-col justify-end items-center gap-1 min-w-0 cursor-pointer"
                    >
                      <div
                        className="w-full max-w-[38px] rounded-t-lg transition-all duration-150 group-hover:brightness-110 group-hover:ring-2 group-hover:ring-[#7a4a2b]/60"
                        style={{
                          height: `${pct}%`,
                          background: 'linear-gradient(180deg, #d9a66c, #7a4a2b)',
                        }}
                      />
                      <span className="text-[10px] text-[#5e4d41] group-hover:text-[#2a1d15] group-hover:font-semibold truncate w-full text-center tabular-nums transition-colors">
                        {pt.bucket.slice(5)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Busy Hours Order Heatmap */}
          <div className="admin-card p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-[#2a1d15]">
                Jam Ramai Pesanan - Heatmap Jam × Hari (WITA)
              </h2>
              <div className="flex items-center gap-1.5 text-[10.5px] text-[#5e4d41]">
                <span>Sepi</span>
                {[0.08, 0.3, 0.55, 0.85].map((op) => (
                  <span
                    key={op}
                    className="w-3.5 h-3.5 rounded"
                    style={{
                      backgroundColor: op < 0.1 ? 'rgba(42,29,21,0.06)' : `rgba(22, 59, 40, ${op})`,
                    }}
                  />
                ))}
                <span>Ramai (ketuk sel untuk rincian)</span>
              </div>
            </div>
            <div className="overflow-x-auto overflow-y-hidden">
              <div
                className="min-w-[640px] space-y-1.5 p-0.5"
                onMouseLeave={() => setHoveredTip(null)}
              >
                <div className="grid grid-cols-[44px_repeat(16,minmax(0,1fr))] gap-1 text-[10px] text-[#5e4d41] tabular-nums">
                  <span />
                  {HEATMAP_HOURS.map((h) => (
                    <span key={h} className="text-center">
                      {String(h).padStart(2, '0')}
                    </span>
                  ))}
                </div>
                {DAY_LABELS.map((dayLabel, dayIdx) => (
                  <div
                    key={dayLabel}
                    className="grid grid-cols-[44px_repeat(16,minmax(0,1fr))] gap-1 items-center"
                  >
                    <span className="text-[11px] font-semibold text-[#6a5546]">{dayLabel}</span>
                    {HEATMAP_HOURS.map((h) => {
                      const cell = orderHeatmapLookup.map.get(`${dayIdx}-${h}`);
                      const cnt = cell?.count ?? 0;
                      const rev = cell?.revenue ?? 0;
                      const intensity = cnt / orderHeatmapLookup.maxVal;
                      const bg =
                        cnt === 0
                          ? 'rgba(42,29,21,0.06)'
                          : `rgba(22, 59, 40, ${Math.max(0.22, Math.min(0.95, intensity))})`;
                      const hourRange = `${String(h).padStart(2, '0')}:00–${String((h + 1) % 24).padStart(2, '0')}:00 WITA`;
                      return (
                        <div
                          key={h}
                          tabIndex={0}
                          onClick={(e) =>
                            showTip(
                              e.currentTarget,
                              `${dayLabel} · ${hourRange}`,
                              `${cnt} pesanan`,
                              rev > 0 ? `Omzet ${formatRp(rev)}` : 'Belum ada transaksi'
                            )
                          }
                          onMouseEnter={(e) =>
                            showTip(
                              e.currentTarget,
                              `${dayLabel} · ${hourRange}`,
                              `${cnt} pesanan`,
                              rev > 0 ? `Omzet ${formatRp(rev)}` : 'Belum ada transaksi'
                            )
                          }
                          onFocus={(e) =>
                            showTip(
                              e.currentTarget,
                              `${dayLabel} · ${hourRange}`,
                              `${cnt} pesanan`,
                              rev > 0 ? `Omzet ${formatRp(rev)}` : 'Belum ada transaksi'
                            )
                          }
                          onBlur={() => setHoveredTip(null)}
                          className="h-6 rounded-md cursor-pointer hover:ring-2 hover:ring-inset hover:ring-[#163B28]/80 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#163B28] outline-none"
                          style={{ backgroundColor: bg }}
                        />
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: MENU & HPP */}
      {tab === 'menu' && (
        <div className="admin-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#2a1d15]/[0.04] text-[#6a5546] uppercase text-[10.5px] tracking-wider">
                <tr>
                  <th className="py-3 px-4">Menu</th>
                  <th className="py-3 px-4">Kategori</th>
                  <th className="py-3 px-4 text-right">Qty</th>
                  <th className="py-3 px-4 text-right">Penjualan</th>
                  <th className="py-3 px-4 text-right">HPP</th>
                  <th className="py-3 px-4 text-right">Laba Kotor</th>
                  <th className="py-3 px-4 text-right">Margin</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#2a1d15]/8 tabular-nums">
                {menuRows.map((r) => (
                  <tr key={r.menuItemId} className="hover:bg-white/60">
                    <td className="py-3 px-4 font-semibold text-[#2a1d15]">{r.name}</td>
                    <td className="py-3 px-4 text-[#5e4d41]">{r.category}</td>
                    <td className="py-3 px-4 text-right">{r.qty}</td>
                    <td className="py-3 px-4 text-right font-semibold">{formatRp(r.revenue)}</td>
                    <td className="py-3 px-4 text-right text-[#5e4d41]">{formatRp(r.hpp)}</td>
                    <td className="py-3 px-4 text-right font-semibold text-[#163B28]">
                      {formatRp(r.profit)}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                          r.marginPct < 55
                            ? 'bg-rose-600/15 text-rose-700'
                            : 'bg-[#163B28]/12 text-[#163B28]'
                        }`}
                      >
                        {r.marginPct.toFixed(1)}%
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="bg-[#2e1f17] text-[#fbf1e6] font-semibold tabular-nums">
                <tr>
                  <td className="py-3 px-4" colSpan={2}>
                    Total Periode
                  </td>
                  <td className="py-3 px-4 text-right">{menuTotals.qty}</td>
                  <td className="py-3 px-4 text-right">{formatRp(menuTotals.revenue)}</td>
                  <td className="py-3 px-4 text-right">{formatRp(menuTotals.hpp)}</td>
                  <td className="py-3 px-4 text-right">{formatRp(menuTotals.profit)}</td>
                  <td className="py-3 px-4 text-right">{menuTotals.marginPct.toFixed(1)}%</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: TABLES & HEATMAP */}
      {tab === 'tables' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {tableRows.map((t) => (
              <div key={t.tableId} className="admin-card p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-display text-2xl font-semibold text-[#2a1d15]">{t.code}</span>
                  <span className="text-[10.5px] uppercase px-2 py-0.5 rounded-full bg-[#2a1d15]/8 text-[#5e4d41] font-semibold">
                    {t.type === 'vip' ? 'VIP' : 'Reguler'}
                  </span>
                </div>
                <div className="text-sm font-semibold text-[#7a4a2b] tabular-nums">
                  {formatRp(t.revenue)}
                </div>
                <div className="h-2 rounded-full bg-[#2a1d15]/10 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[#a0673f]"
                    style={{ width: `${Math.min(100, t.occupancyPct)}%` }}
                  />
                </div>
                <div className="flex justify-between text-[11px] text-[#5e4d41] tabular-nums">
                  <span>{t.sessionCount} sesi</span>
                  <span>Okupansi {t.occupancyPct}%</span>
                </div>
              </div>
            ))}
          </div>

          <div className="admin-card p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-[#2a1d15]">
                Heatmap Okupansi Jam × Hari (WITA)
              </h2>
              <div className="flex items-center gap-1.5 text-[10.5px] text-[#5e4d41]">
                <span>Kosong</span>
                {[0.08, 0.3, 0.55, 0.85].map((op) => (
                  <span
                    key={op}
                    className="w-3.5 h-3.5 rounded"
                    style={{
                      backgroundColor: op < 0.1 ? 'rgba(42,29,21,0.06)' : `rgba(160, 103, 63, ${op})`,
                    }}
                  />
                ))}
                <span>Padat (ketuk sel untuk rincian)</span>
              </div>
            </div>
            <div className="overflow-x-auto overflow-y-hidden">
              <div
                className="min-w-[640px] space-y-1.5 p-0.5"
                onMouseLeave={() => setHoveredTip(null)}
              >
                <div className="grid grid-cols-[44px_repeat(16,minmax(0,1fr))] gap-1 text-[10px] text-[#5e4d41] tabular-nums">
                  <span />
                  {HEATMAP_HOURS.map((h) => (
                    <span key={h} className="text-center">
                      {String(h).padStart(2, '0')}
                    </span>
                  ))}
                </div>
                {DAY_LABELS.map((dayLabel, dayIdx) => (
                  <div
                    key={dayLabel}
                    className="grid grid-cols-[44px_repeat(16,minmax(0,1fr))] gap-1 items-center"
                  >
                    <span className="text-[11px] font-semibold text-[#6a5546]">{dayLabel}</span>
                    {HEATMAP_HOURS.map((h) => {
                      const mins = heatmapLookup.map.get(`${dayIdx}-${h}`) ?? 0;
                      const intensity = mins / heatmapLookup.maxVal;
                      const bg =
                        mins === 0
                          ? 'rgba(42,29,21,0.06)'
                          : `rgba(160, 103, 63, ${Math.max(0.22, Math.min(0.95, intensity))})`;
                      const hourRange = `${String(h).padStart(2, '0')}:00–${String((h + 1) % 24).padStart(2, '0')}:00 WITA`;
                      return (
                        <div
                          key={h}
                          tabIndex={0}
                          onClick={(e) =>
                            showTip(
                              e.currentTarget,
                              `${dayLabel} · ${hourRange}`,
                              `${mins} menit terpakai`,
                              mins > 0 ? `Setara ${(mins / 60).toFixed(1)} jam bermain` : 'Meja kosong'
                            )
                          }
                          onMouseEnter={(e) =>
                            showTip(
                              e.currentTarget,
                              `${dayLabel} · ${hourRange}`,
                              `${mins} menit terpakai`,
                              mins > 0 ? `Setara ${(mins / 60).toFixed(1)} jam bermain` : 'Meja kosong'
                            )
                          }
                          onFocus={(e) =>
                            showTip(
                              e.currentTarget,
                              `${dayLabel} · ${hourRange}`,
                              `${mins} menit terpakai`,
                              mins > 0 ? `Setara ${(mins / 60).toFixed(1)} jam bermain` : 'Meja kosong'
                            )
                          }
                          onBlur={() => setHoveredTip(null)}
                          className="h-6 rounded-md cursor-pointer hover:ring-2 hover:ring-inset hover:ring-[#7a4a2b]/85 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#7a4a2b] outline-none"
                          style={{ backgroundColor: bg }}
                        />
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: SHIFT RECONCILIATION */}
      {tab === 'shifts' && !shiftDetail && (
        <div className="admin-card p-8 text-center text-xs text-[#5e4d41]">
          Belum ada data shift kasir pada rentang tanggal ini.
        </div>
      )}
      {tab === 'shifts' && shiftDetail && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="admin-card p-5 space-y-3">
            <h2 className="text-base font-semibold text-[#2a1d15]">Rekonsiliasi Kas Shift</h2>
            <div className="text-xs text-[#5e4d41]">
              Kasir: <strong className="text-[#2a1d15]">{shiftDetail.shift.cashierName}</strong> ·{' '}
              {shiftDetail.shift.deviceName}
            </div>
            <div className="space-y-2 text-xs pt-2 border-t border-[#2a1d15]/10 tabular-nums">
              <div className="flex justify-between">
                <span className="text-[#5e4d41]">Kas Awal</span>
                <span className="font-semibold">{formatRp(shiftDetail.shift.openingCash)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#5e4d41]">Penjualan Tunai</span>
                <span className="font-semibold">{formatRp(shiftDetail.cashSales)}</span>
              </div>
              {(shiftDetail.cashInTotal ?? 0) > 0 && (
                <div className="flex justify-between">
                  <span className="text-[#5e4d41]">Kas Masuk Shift</span>
                  <span className="font-semibold text-[#163B28]">
                    +{formatRp(shiftDetail.cashInTotal ?? 0)}
                  </span>
                </div>
              )}
              {(shiftDetail.cashOutTotal ?? 0) > 0 && (
                <div className="flex justify-between">
                  <span className="text-[#5e4d41]">Kas Keluar Shift</span>
                  <span className="font-semibold text-rose-700">
                    -{formatRp(shiftDetail.cashOutTotal ?? 0)}
                  </span>
                </div>
              )}
              <div className="flex justify-between font-semibold text-sm pt-1 border-t border-[#2a1d15]/10">
                <span>Kas Seharusnya</span>
                <span>{formatRp(shiftDetail.expectedCash)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#5e4d41]">Kas Aktual Tutup Shift</span>
                <span className="font-semibold">
                  {shiftDetail.actualCash !== null ? formatRp(shiftDetail.actualCash) : 'Shift masih buka'}
                </span>
              </div>
              {shiftDetail.cashVariance !== null && (
                <div className="flex justify-between">
                  <span className="text-[#5e4d41]">Selisih Kas</span>
                  <span
                    className={`font-semibold ${
                      shiftDetail.cashVariance === 0 ? 'text-[#163B28]' : 'text-rose-700'
                    }`}
                  >
                    {shiftDetail.cashVariance > 0 ? '+' : ''}
                    {formatRp(shiftDetail.cashVariance)}
                  </span>
                </div>
              )}
              {(shiftDetail.shift.cashDrop !== null && shiftDetail.shift.cashDrop !== undefined) ||
              (shiftDetail.shift.leftInDrawer !== null &&
                shiftDetail.shift.leftInDrawer !== undefined) ? (
                <div className="pt-2 border-t border-[#2a1d15]/10 space-y-1.5">
                  {shiftDetail.shift.cashDrop !== null &&
                    shiftDetail.shift.cashDrop !== undefined && (
                      <div className="flex justify-between">
                        <span className="text-[#5e4d41]">Setor Brankas</span>
                        <span className="font-semibold text-[#7a4a2b]">
                          {formatRp(shiftDetail.shift.cashDrop)}
                        </span>
                      </div>
                    )}
                  {shiftDetail.shift.leftInDrawer !== null &&
                    shiftDetail.shift.leftInDrawer !== undefined && (
                      <div className="flex justify-between">
                        <span className="text-[#5e4d41]">Ditinggal di Laci (Modal Shift Berikutnya)</span>
                        <span className="font-semibold text-[#2a1d15]">
                          {formatRp(shiftDetail.shift.leftInDrawer)}
                        </span>
                      </div>
                    )}
                </div>
              ) : null}
              {shiftDetail.shift.closeNote && (
                <div className="pt-2 border-t border-[#2a1d15]/10">
                  <div className="text-[11px] font-semibold text-[#5e4d41]">Catatan Tutup Shift / Selisih Kas</div>
                  <div className="mt-1 rounded-xl bg-[#fbf5ec] border border-[#2a1d15]/10 px-3 py-2 text-xs text-[#2a1d15]">
                    {shiftDetail.shift.closeNote}
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="space-y-4">
            <div className="admin-card p-5 space-y-3">
              <h2 className="text-base font-semibold text-[#2a1d15]">Penjualan per Metode</h2>
              <div className="space-y-2 tabular-nums text-xs">
                {shiftDetail.paymentsByMethod.map((pm) => (
                  <div
                    key={pm.method}
                    className="flex items-center justify-between rounded-2xl bg-white/80 px-3.5 py-2.5 border border-[#2a1d15]/8"
                  >
                    <span className="font-semibold text-[#2a1d15]">
                      {PAYMENT_LABELS[pm.method] ?? pm.method}
                    </span>
                    <span className="text-[#5e4d41]">{pm.count} transaksi</span>
                    <span className="font-semibold text-[#7a4a2b]">{formatRp(pm.amount)}</span>
                  </div>
                ))}
                {shiftDetail.paymentsByMethod.length === 0 && (
                  <div className="text-[#5e4d41] py-4 text-center">Belum ada pembayaran di shift ini.</div>
                )}
              </div>
            </div>

            {(shiftDetail.cashMovements?.length ?? 0) > 0 && (
              <div className="admin-card p-5 space-y-3">
                <h2 className="text-base font-semibold text-[#2a1d15]">
                  Rincian Kas Masuk / Keluar ({shiftDetail.cashMovements!.length})
                </h2>
                <div className="space-y-2 text-xs">
                  {shiftDetail.cashMovements!.map((mv) => (
                    <div
                      key={mv.id}
                      className="flex items-center justify-between gap-3 rounded-2xl bg-white/80 px-3.5 py-2.5 border border-[#2a1d15]/8"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-[#2a1d15] truncate">{mv.reason}</div>
                        <div className="text-[11px] text-[#5e4d41]">
                          {mv.userName} ·{' '}
                          {new Date(mv.createdAt).toLocaleTimeString('id-ID', {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </div>
                      </div>
                      <span
                        className={`font-bold tabular-nums shrink-0 ${
                          mv.type === 'in' ? 'text-[#163B28]' : 'text-rose-700'
                        }`}
                      >
                        {mv.type === 'in' ? '+' : '-'}
                        {formatRp(mv.amount)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 5: MONTHLY PBJT TAX */}
      {tab === 'tax' && (
        <div className="admin-card overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#2a1d15]/8">
            <h2 className="text-base font-semibold text-[#2a1d15]">
              Rekap Pajak Bulanan PBJT Tahun {taxYear}
            </h2>
            <p className="text-[11px] text-[#5e4d41] mt-0.5">
              Dipisah per kategori PBJT F&amp;B, Hiburan Biliar, dan Hiburan Khusus. Data omzet
              bruto ini merupakan bahan rekap internal pemilik untuk pelaporan PBJT &amp; acuan PPh
              Final UMKM (bukan pelaporan/konsultasi pajak resmi).
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs tabular-nums">
              <thead className="bg-[#2a1d15]/[0.04] text-[#6a5546] uppercase text-[10.5px]">
                <tr>
                  <th className="py-3 px-3.5">Bulan</th>
                  <th className="py-3 px-3.5 text-right">Pesanan</th>
                  <th className="py-3 px-3.5 text-right">Omzet Bruto</th>
                  <th className="py-3 px-3.5 text-right">Service</th>
                  <th className="py-3 px-3.5 text-right">PBJT F&amp;B</th>
                  <th className="py-3 px-3.5 text-right">PBJT Hiburan</th>
                  <th className="py-3 px-3.5 text-right">PBJT Khusus</th>
                  <th className="py-3 px-3.5 text-right">Total PBJT</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#2a1d15]/8">
                {taxMonths.map((m) => (
                  <tr key={m.month} className="hover:bg-white/60">
                    <td className="py-2.5 px-3.5 font-semibold text-[#2a1d15]">{m.label}</td>
                    <td className="py-2.5 px-3.5 text-right">{m.orderCount}</td>
                    <td className="py-2.5 px-3.5 text-right">{formatRp(m.grossRevenue)}</td>
                    <td className="py-2.5 px-3.5 text-right">{formatRp(m.service)}</td>
                    <td className="py-2.5 px-3.5 text-right">{formatRp(m.pbjtFnb)}</td>
                    <td className="py-2.5 px-3.5 text-right">{formatRp(m.pbjtHiburan)}</td>
                    <td className="py-2.5 px-3.5 text-right">{formatRp(m.pbjtHiburanKhusus)}</td>
                    <td className="py-2.5 px-3.5 text-right font-semibold text-[#7a4a2b]">
                      {formatRp(m.totalTax)}
                    </td>
                  </tr>
                ))}
              </tbody>
              {taxAnnual && (
                <tfoot className="bg-[#2e1f17] text-[#fbf1e6] font-semibold">
                  <tr>
                    <td className="py-3 px-3.5">TOTAL {taxYear}</td>
                    <td className="py-3 px-3.5 text-right">{taxAnnual.orderCount}</td>
                    <td className="py-3 px-3.5 text-right">{formatRp(taxAnnual.grossRevenue)}</td>
                    <td className="py-3 px-3.5 text-right">{formatRp(taxAnnual.service)}</td>
                    <td className="py-3 px-3.5 text-right">{formatRp(taxAnnual.pbjtFnb)}</td>
                    <td className="py-3 px-3.5 text-right">{formatRp(taxAnnual.pbjtHiburan)}</td>
                    <td className="py-3 px-3.5 text-right">{formatRp(taxAnnual.pbjtHiburanKhusus)}</td>
                    <td className="py-3 px-3.5 text-right">{formatRp(taxAnnual.totalTax)}</td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </div>
      )}

      {typeof document !== 'undefined' &&
        createPortal(
          <div
            role="tooltip"
            aria-hidden={!hoveredTip}
            style={{
              transform: hoveredTip
                ? `translate3d(${Math.round(hoveredTip.x)}px, ${Math.round(hoveredTip.y)}px, 0) translate(-50%, -100%)`
                : 'translate3d(-9999px, -9999px, 0)',
              opacity: hoveredTip ? 1 : 0,
            }}
            className="fixed left-0 top-0 z-[9999] pointer-events-none rounded-xl border border-[#d9a66c]/35 bg-[#1e140e] px-3 py-2 text-[#fbf1e6] shadow-2xl whitespace-nowrap will-change-transform"
          >
            {hoveredTip && (
              <>
                <div className="text-[10.5px] font-medium text-[#d9a66c] tabular-nums">
                  {hoveredTip.title}
                </div>
                <div className="text-xs font-bold tabular-nums mt-0.5">{hoveredTip.primary}</div>
                {hoveredTip.secondary && (
                  <div className="text-[10.5px] text-[#faecdc]/75 tabular-nums mt-0.5">
                    {hoveredTip.secondary}
                  </div>
                )}
              </>
            )}
          </div>,
          document.body
        )}
      </div>
    </>
  );
};
