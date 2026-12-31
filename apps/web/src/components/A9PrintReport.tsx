import React from 'react';
import {
  formatNumber,
  formatRp,
  type ApiMenuReportRow,
  type ApiMonthlyTaxRow,
  type ApiReportSummary,
  type ApiSalesTrendPoint,
  type ApiShiftReportDetail,
  type ApiTableHeatmapCell,
  type ApiTableReportRow,
} from '../lib/api.js';

export type PrintReportTab = 'sales' | 'menu' | 'tables' | 'shifts' | 'tax';

interface A9PrintReportProps {
  tab: PrintReportTab;
  from: string;
  to: string;
  taxYear: number;
  outletName?: string;
  outletAddress?: string;
  dayStartHour?: number;
  summary: ApiReportSummary | null;
  trend: ApiSalesTrendPoint[];
  orderHeatmap: Array<{ dayOfWeek: number; hour: number; orderCount: number; revenue: number }>;
  menuRows: ApiMenuReportRow[];
  menuTotals: { qty: number; revenue: number; hpp: number; profit: number; marginPct: number };
  tableRows: ApiTableReportRow[];
  tableHeatmap: ApiTableHeatmapCell[];
  shiftDetail: ApiShiftReportDetail | null;
  taxMonths: ApiMonthlyTaxRow[];
  taxAnnual: Omit<ApiMonthlyTaxRow, 'month' | 'label'> | null;
}

const DAY_NAMES_FULL = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];

const METHOD_LABELS: Record<string, string> = {
  cash: 'Tunai',
  qris: 'QRIS',
  debit: 'Kartu Debit',
  transfer: 'Transfer Bank',
};

const REPORT_TITLES: Record<PrintReportTab, { title: string; docCode: string }> = {
  sales: { title: 'LAPORAN PENJUALAN & RINGKASAN OMZET', docCode: 'LAP-PJL' },
  menu: { title: 'LAPORAN PERFORMA MENU & MARGIN HPP', docCode: 'LAP-MNU' },
  tables: { title: 'LAPORAN KINERJA & OKUPANSI MEJA BILIAR', docCode: 'LAP-MJA' },
  shifts: { title: 'LAPORAN REKONSILIASI KAS SHIFT', docCode: 'LAP-SHF' },
  tax: { title: 'REKAPITULASI PAJAK BULANAN PBJT', docCode: 'LAP-PJK' },
};

function fmtHourRange(hour: number): string {
  const start = String(hour).padStart(2, '0');
  const end = String((hour + 1) % 24).padStart(2, '0');
  return `${start}:00 - ${end}:00 WITA`;
}

export const A9PrintReport: React.FC<A9PrintReportProps> = ({
  tab,
  from,
  to,
  taxYear,
  outletName = 'Coffee & Cue Makassar',
  outletAddress = 'Jl. Penghibur No. 48, Losari, Makassar',
  dayStartHour = 6,
  summary,
  trend,
  orderHeatmap,
  menuRows,
  menuTotals,
  tableRows,
  tableHeatmap,
  shiftDetail,
  taxMonths,
  taxAnnual,
}) => {
  const meta = REPORT_TITLES[tab];
  const dayStartText = `${String(dayStartHour).padStart(2, '0')}.00`;
  const printedAt = new Date().toLocaleString('id-ID', {
    dateStyle: 'long',
    timeStyle: 'short',
    timeZone: 'Asia/Makassar',
  });

  const periodText =
    tab === 'tax'
      ? `Tahun Pajak ${taxYear} (Januari - Desember ${taxYear})`
      : tab === 'shifts' && shiftDetail
        ? `Shift ${shiftDetail.shift.cashierName} · ${new Date(shiftDetail.shift.openedAt).toLocaleDateString('id-ID', { dateStyle: 'long' })}`
        : `${from} s/d ${to}`;

  const docNumber = `${meta.docCode}/${(tab === 'tax' ? String(taxYear) : to.replace(/-/g, ''))}`;

  const trendTotals = trend.reduce(
    (acc, pt) => ({
      orders: acc.orders + pt.orderCount,
      fnb: acc.fnb + pt.fnbRevenue,
      table: acc.table + pt.tableRevenue,
      discount: acc.discount + pt.discount,
      tax: acc.tax + pt.tax,
      revenue: acc.revenue + pt.revenue,
    }),
    { orders: 0, fnb: 0, table: 0, discount: 0, tax: 0, revenue: 0 }
  );

  const topOrderHours = [...orderHeatmap]
    .filter((c) => c.orderCount > 0)
    .sort((a, b) => b.revenue - a.revenue || b.orderCount - a.orderCount)
    .slice(0, 6);

  const tableTotals = tableRows.reduce(
    (acc, r) => ({
      sessions: acc.sessions + r.sessionCount,
      minutes: acc.minutes + r.totalMinutes,
      revenue: acc.revenue + r.revenue,
    }),
    { sessions: 0, minutes: 0, revenue: 0 }
  );

  const topTableHours = [...tableHeatmap]
    .filter((c) => c.occupiedMinutes > 0)
    .sort((a, b) => b.occupiedMinutes - a.occupiedMinutes)
    .slice(0, 6);

  return (
    <article className="hidden print:block text-[#1a1411] bg-white text-[10.5px] leading-relaxed">
      {/* 1. KOP SURAT RESMI */}
      <header className="flex items-start justify-between gap-4 pb-3 border-b-2 border-[#1e130d]">
        <div className="flex items-center gap-3.5">
          <img
            src="/images/v2/logo-mark-black.webp"
            alt={outletName}
            className="h-12 w-auto object-contain"
          />
          <div>
            <div className="font-display text-[22px] font-bold tracking-tight text-[#1e130d] leading-none uppercase">
              {outletName}
            </div>
            <div className="text-[10px] text-[#4a3b32] mt-1">
              {outletAddress} · Kafe, Resto &amp; Biliar Lounge
            </div>
            <div className="text-[9.5px] text-[#6b5a4e]">
              Batas Hari Operasional: {dayStartText} WITA · Mata Uang: Rupiah (IDR)
            </div>
          </div>
        </div>
        <div className="text-right text-[9.5px] text-[#4a3b32] tabular-nums space-y-0.5 shrink-0">
          <div className="font-bold text-[#1e130d] text-[10.5px]">No. Dok: {docNumber}</div>
          <div>Dicetak: {printedAt} WITA</div>
        </div>
      </header>
      <div className="border-b border-[#1e130d]/30 mt-[2px] mb-4" />

      {/* 2. JUDUL & PERIODE LAPORAN */}
      <section className="text-center mb-4">
        <h1 className="text-[14px] font-bold tracking-[0.06em] text-[#1e130d] uppercase">
          {meta.title}
        </h1>
        <p className="text-[10.5px] text-[#4a3b32] mt-0.5 font-medium">Periode: {periodText}</p>
      </section>

      {/* ==================== TAB 1: PENJUALAN ==================== */}
      {tab === 'sales' && (
        <div className="space-y-4">
          <section className="print-avoid-break">
            <h2 className="text-[11px] font-bold uppercase tracking-wider text-[#1e130d] mb-1.5">
              I. Ringkasan Eksekutif
            </h2>
            <table className="w-full border border-[#2a1d15]/30 text-[10px] tabular-nums">
              <tbody>
                <tr className="bg-[#f7f3ee]">
                  <td className="border border-[#2a1d15]/20 px-3 py-2 w-1/4">
                    <div className="text-[9px] uppercase text-[#6b5a4e]">Total Omzet</div>
                    <div className="text-[13px] font-bold text-[#1e130d] mt-0.5">
                      {formatRp(summary?.revenue ?? 0)}
                    </div>
                    <div className="text-[9px] text-[#594336]">
                      {formatNumber(summary?.orderCount ?? 0)} transaksi lunas
                    </div>
                  </td>
                  <td className="border border-[#2a1d15]/20 px-3 py-2 w-1/4">
                    <div className="text-[9px] uppercase text-[#6b5a4e]">Rata-rata Pesanan</div>
                    <div className="text-[13px] font-bold text-[#1e130d] mt-0.5">
                      {formatRp(summary?.avgOrderValue ?? 0)}
                    </div>
                    <div className="text-[9px] text-[#594336]">
                      F&amp;B {formatRp(summary?.fnbRevenue ?? 0)} · Meja{' '}
                      {formatRp(summary?.tableRevenue ?? 0)}
                    </div>
                  </td>
                  <td className="border border-[#2a1d15]/20 px-3 py-2 w-1/4">
                    <div className="text-[9px] uppercase text-[#6b5a4e]">Laba Kotor (HPP)</div>
                    <div className="text-[13px] font-bold text-[#1e130d] mt-0.5">
                      {formatRp(summary?.grossProfit ?? 0)}
                    </div>
                    <div className="text-[9px] text-[#594336]">
                      Margin kotor: {summary?.grossMarginPct ?? 0}%
                    </div>
                  </td>
                  <td className="border border-[#2a1d15]/20 px-3 py-2 w-1/4">
                    <div className="text-[9px] uppercase text-[#6b5a4e]">PBJT + Service</div>
                    <div className="text-[13px] font-bold text-[#1e130d] mt-0.5">
                      {formatRp((summary?.tax ?? 0) + (summary?.service ?? 0))}
                    </div>
                    <div className="text-[9px] text-[#594336]">
                      Dibatalkan: {summary?.voidCount ?? 0} transaksi
                    </div>
                  </td>
                </tr>
              </tbody>
            </table>
          </section>

          <section>
            <h2 className="text-[11px] font-bold uppercase tracking-wider text-[#1e130d] mb-1.5">
              II. Rincian Penjualan per Periode ({trend.length} baris)
            </h2>
            <table className="w-full border border-[#2a1d15]/30 text-[10px] tabular-nums">
              <thead>
                <tr className="bg-[#2a1d15] text-white">
                  <th className="border border-[#2a1d15]/30 px-2.5 py-1.5 text-left">Periode</th>
                  <th className="border border-[#2a1d15]/30 px-2.5 py-1.5 text-right">Pesanan</th>
                  <th className="border border-[#2a1d15]/30 px-2.5 py-1.5 text-right">Omzet F&amp;B</th>
                  <th className="border border-[#2a1d15]/30 px-2.5 py-1.5 text-right">Meja Biliar</th>
                  <th className="border border-[#2a1d15]/30 px-2.5 py-1.5 text-right">Diskon</th>
                  <th className="border border-[#2a1d15]/30 px-2.5 py-1.5 text-right">Pajak PBJT</th>
                  <th className="border border-[#2a1d15]/30 px-2.5 py-1.5 text-right">Total Omzet</th>
                </tr>
              </thead>
              <tbody>
                {trend.map((pt, idx) => (
                  <tr key={pt.bucket} className={idx % 2 === 1 ? 'bg-[#faf7f4]' : ''}>
                    <td className="border border-[#2a1d15]/15 px-2.5 py-1.5 font-medium">{pt.bucket}</td>
                    <td className="border border-[#2a1d15]/15 px-2.5 py-1.5 text-right">
                      {formatNumber(pt.orderCount)}
                    </td>
                    <td className="border border-[#2a1d15]/15 px-2.5 py-1.5 text-right">
                      {formatRp(pt.fnbRevenue)}
                    </td>
                    <td className="border border-[#2a1d15]/15 px-2.5 py-1.5 text-right">
                      {formatRp(pt.tableRevenue)}
                    </td>
                    <td className="border border-[#2a1d15]/15 px-2.5 py-1.5 text-right">
                      {formatRp(pt.discount)}
                    </td>
                    <td className="border border-[#2a1d15]/15 px-2.5 py-1.5 text-right">
                      {formatRp(pt.tax)}
                    </td>
                    <td className="border border-[#2a1d15]/15 px-2.5 py-1.5 text-right font-semibold">
                      {formatRp(pt.revenue)}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="bg-[#f3ece4] font-bold">
                  <td className="border border-[#2a1d15]/25 px-2.5 py-1.5">TOTAL</td>
                  <td className="border border-[#2a1d15]/25 px-2.5 py-1.5 text-right">
                    {formatNumber(trendTotals.orders)}
                  </td>
                  <td className="border border-[#2a1d15]/25 px-2.5 py-1.5 text-right">
                    {formatRp(trendTotals.fnb)}
                  </td>
                  <td className="border border-[#2a1d15]/25 px-2.5 py-1.5 text-right">
                    {formatRp(trendTotals.table)}
                  </td>
                  <td className="border border-[#2a1d15]/25 px-2.5 py-1.5 text-right">
                    {formatRp(trendTotals.discount)}
                  </td>
                  <td className="border border-[#2a1d15]/25 px-2.5 py-1.5 text-right">
                    {formatRp(trendTotals.tax)}
                  </td>
                  <td className="border border-[#2a1d15]/25 px-2.5 py-1.5 text-right">
                    {formatRp(trendTotals.revenue)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </section>

          {topOrderHours.length > 0 && (
            <section className="print-avoid-break">
              <h2 className="text-[11px] font-bold uppercase tracking-wider text-[#1e130d] mb-1.5">
                III. Jam Paling Ramai (6 Slot Tertinggi)
              </h2>
              <table className="w-full border border-[#2a1d15]/30 text-[10px] tabular-nums">
                <thead>
                  <tr className="bg-[#f3ece4] text-[#1e130d]">
                    <th className="border border-[#2a1d15]/20 px-2.5 py-1.5 text-left w-10">No.</th>
                    <th className="border border-[#2a1d15]/20 px-2.5 py-1.5 text-left">Hari</th>
                    <th className="border border-[#2a1d15]/20 px-2.5 py-1.5 text-left">Rentang Jam</th>
                    <th className="border border-[#2a1d15]/20 px-2.5 py-1.5 text-right">Pesanan</th>
                    <th className="border border-[#2a1d15]/20 px-2.5 py-1.5 text-right">Total Omzet</th>
                  </tr>
                </thead>
                <tbody>
                  {topOrderHours.map((slot, i) => (
                    <tr key={`${slot.dayOfWeek}-${slot.hour}`}>
                      <td className="border border-[#2a1d15]/15 px-2.5 py-1">{i + 1}</td>
                      <td className="border border-[#2a1d15]/15 px-2.5 py-1 font-medium">
                        {DAY_NAMES_FULL[slot.dayOfWeek] ?? '-'}
                      </td>
                      <td className="border border-[#2a1d15]/15 px-2.5 py-1">
                        {fmtHourRange(slot.hour)}
                      </td>
                      <td className="border border-[#2a1d15]/15 px-2.5 py-1 text-right">
                        {formatNumber(slot.orderCount)}
                      </td>
                      <td className="border border-[#2a1d15]/15 px-2.5 py-1 text-right font-semibold">
                        {formatRp(slot.revenue)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}
        </div>
      )}

      {/* ==================== TAB 2: MENU & HPP ==================== */}
      {tab === 'menu' && (
        <section>
          <h2 className="text-[11px] font-bold uppercase tracking-wider text-[#1e130d] mb-1.5">
            Rincian Penjualan Menu &amp; Margin HPP ({menuRows.length} item)
          </h2>
          <table className="w-full border border-[#2a1d15]/30 text-[10px] tabular-nums">
            <thead>
              <tr className="bg-[#2a1d15] text-white">
                <th className="border border-[#2a1d15]/30 px-2 py-1.5 text-left w-8">No.</th>
                <th className="border border-[#2a1d15]/30 px-2.5 py-1.5 text-left">Nama Menu</th>
                <th className="border border-[#2a1d15]/30 px-2.5 py-1.5 text-left">Kategori</th>
                <th className="border border-[#2a1d15]/30 px-2 py-1.5 text-right">Qty</th>
                <th className="border border-[#2a1d15]/30 px-2.5 py-1.5 text-right">Omzet</th>
                <th className="border border-[#2a1d15]/30 px-2.5 py-1.5 text-right">Total HPP</th>
                <th className="border border-[#2a1d15]/30 px-2.5 py-1.5 text-right">Laba Kotor</th>
                <th className="border border-[#2a1d15]/30 px-2 py-1.5 text-right">Margin</th>
              </tr>
            </thead>
            <tbody>
              {menuRows.map((r, idx) => (
                <tr key={r.menuItemId} className={idx % 2 === 1 ? 'bg-[#faf7f4]' : ''}>
                  <td className="border border-[#2a1d15]/15 px-2 py-1.5">{idx + 1}</td>
                  <td className="border border-[#2a1d15]/15 px-2.5 py-1.5 font-medium">{r.name}</td>
                  <td className="border border-[#2a1d15]/15 px-2.5 py-1.5 text-[#594336]">{r.category}</td>
                  <td className="border border-[#2a1d15]/15 px-2 py-1.5 text-right">
                    {formatNumber(r.qty)}
                  </td>
                  <td className="border border-[#2a1d15]/15 px-2.5 py-1.5 text-right">
                    {formatRp(r.revenue)}
                  </td>
                  <td className="border border-[#2a1d15]/15 px-2.5 py-1.5 text-right">
                    {formatRp(r.hpp)}
                  </td>
                  <td className="border border-[#2a1d15]/15 px-2.5 py-1.5 text-right font-semibold">
                    {formatRp(r.profit)}
                  </td>
                  <td className="border border-[#2a1d15]/15 px-2 py-1.5 text-right">
                    {r.marginPct}%
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="bg-[#f3ece4] font-bold">
                <td colSpan={3} className="border border-[#2a1d15]/25 px-2.5 py-1.5">
                  TOTAL
                </td>
                <td className="border border-[#2a1d15]/25 px-2 py-1.5 text-right">
                  {formatNumber(menuTotals.qty)}
                </td>
                <td className="border border-[#2a1d15]/25 px-2.5 py-1.5 text-right">
                  {formatRp(menuTotals.revenue)}
                </td>
                <td className="border border-[#2a1d15]/25 px-2.5 py-1.5 text-right">
                  {formatRp(menuTotals.hpp)}
                </td>
                <td className="border border-[#2a1d15]/25 px-2.5 py-1.5 text-right">
                  {formatRp(menuTotals.profit)}
                </td>
                <td className="border border-[#2a1d15]/25 px-2 py-1.5 text-right">
                  {menuTotals.marginPct}%
                </td>
              </tr>
            </tfoot>
          </table>
        </section>
      )}

      {/* ==================== TAB 3: MEJA BILIAR ==================== */}
      {tab === 'tables' && (
        <div className="space-y-4">
          <section>
            <h2 className="text-[11px] font-bold uppercase tracking-wider text-[#1e130d] mb-1.5">
              I. Kinerja &amp; Okupansi per Meja ({tableRows.length} meja)
            </h2>
            <table className="w-full border border-[#2a1d15]/30 text-[10px] tabular-nums">
              <thead>
                <tr className="bg-[#2a1d15] text-white">
                  <th className="border border-[#2a1d15]/30 px-2 py-1.5 text-left w-8">No.</th>
                  <th className="border border-[#2a1d15]/30 px-2.5 py-1.5 text-left">Kode Meja</th>
                  <th className="border border-[#2a1d15]/30 px-2.5 py-1.5 text-left">Tipe</th>
                  <th className="border border-[#2a1d15]/30 px-2.5 py-1.5 text-right">Jumlah Sesi</th>
                  <th className="border border-[#2a1d15]/30 px-2.5 py-1.5 text-right">Durasi Main</th>
                  <th className="border border-[#2a1d15]/30 px-2.5 py-1.5 text-right">Total Omzet</th>
                  <th className="border border-[#2a1d15]/30 px-2.5 py-1.5 text-right">Okupansi</th>
                </tr>
              </thead>
              <tbody>
                {tableRows.map((r, idx) => (
                  <tr key={r.tableId} className={idx % 2 === 1 ? 'bg-[#faf7f4]' : ''}>
                    <td className="border border-[#2a1d15]/15 px-2 py-1.5">{idx + 1}</td>
                    <td className="border border-[#2a1d15]/15 px-2.5 py-1.5 font-semibold">
                      Meja {r.code}
                    </td>
                    <td className="border border-[#2a1d15]/15 px-2.5 py-1.5">
                      {r.type === 'vip' ? 'VIP' : 'Reguler'}
                    </td>
                    <td className="border border-[#2a1d15]/15 px-2.5 py-1.5 text-right">
                      {formatNumber(r.sessionCount)}
                    </td>
                    <td className="border border-[#2a1d15]/15 px-2.5 py-1.5 text-right">
                      {(r.totalMinutes / 60).toFixed(1)} jam
                    </td>
                    <td className="border border-[#2a1d15]/15 px-2.5 py-1.5 text-right font-semibold">
                      {formatRp(r.revenue)}
                    </td>
                    <td className="border border-[#2a1d15]/15 px-2.5 py-1.5 text-right">
                      {r.occupancyPct}%
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="bg-[#f3ece4] font-bold">
                  <td colSpan={3} className="border border-[#2a1d15]/25 px-2.5 py-1.5">
                    TOTAL
                  </td>
                  <td className="border border-[#2a1d15]/25 px-2.5 py-1.5 text-right">
                    {formatNumber(tableTotals.sessions)}
                  </td>
                  <td className="border border-[#2a1d15]/25 px-2.5 py-1.5 text-right">
                    {(tableTotals.minutes / 60).toFixed(1)} jam
                  </td>
                  <td className="border border-[#2a1d15]/25 px-2.5 py-1.5 text-right">
                    {formatRp(tableTotals.revenue)}
                  </td>
                  <td className="border border-[#2a1d15]/25 px-2.5 py-1.5 text-right">-</td>
                </tr>
              </tfoot>
            </table>
          </section>

          {topTableHours.length > 0 && (
            <section className="print-avoid-break">
              <h2 className="text-[11px] font-bold uppercase tracking-wider text-[#1e130d] mb-1.5">
                II. Slot Jam Puncak Okupansi Meja (6 Tertinggi)
              </h2>
              <table className="w-full border border-[#2a1d15]/30 text-[10px] tabular-nums">
                <thead>
                  <tr className="bg-[#f3ece4] text-[#1e130d]">
                    <th className="border border-[#2a1d15]/20 px-2.5 py-1.5 text-left w-10">No.</th>
                    <th className="border border-[#2a1d15]/20 px-2.5 py-1.5 text-left">Hari</th>
                    <th className="border border-[#2a1d15]/20 px-2.5 py-1.5 text-left">Rentang Jam</th>
                    <th className="border border-[#2a1d15]/20 px-2.5 py-1.5 text-right">Durasi Terpakai</th>
                  </tr>
                </thead>
                <tbody>
                  {topTableHours.map((slot, i) => (
                    <tr key={`${slot.dayOfWeek}-${slot.hour}`}>
                      <td className="border border-[#2a1d15]/15 px-2.5 py-1">{i + 1}</td>
                      <td className="border border-[#2a1d15]/15 px-2.5 py-1 font-medium">
                        {DAY_NAMES_FULL[slot.dayOfWeek] ?? '-'}
                      </td>
                      <td className="border border-[#2a1d15]/15 px-2.5 py-1">
                        {fmtHourRange(slot.hour)}
                      </td>
                      <td className="border border-[#2a1d15]/15 px-2.5 py-1 text-right font-semibold">
                        {slot.occupiedMinutes} menit ({(slot.occupiedMinutes / 60).toFixed(1)} jam)
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}
        </div>
      )}

      {/* ==================== TAB 4: REKONSILIASI SHIFT ==================== */}
      {tab === 'shifts' && shiftDetail && (
        <div className="space-y-4">
          <section className="print-avoid-break">
            <h2 className="text-[11px] font-bold uppercase tracking-wider text-[#1e130d] mb-1.5">
              I. Identitas Shift Kasir
            </h2>
            <table className="w-full border border-[#2a1d15]/30 text-[10px]">
              <tbody>
                <tr>
                  <td className="border border-[#2a1d15]/20 bg-[#f7f3ee] px-2.5 py-1.5 font-semibold w-1/5">
                    Kasir Bertugas
                  </td>
                  <td className="border border-[#2a1d15]/20 px-2.5 py-1.5 w-3/10">
                    {shiftDetail.shift.cashierName}
                  </td>
                  <td className="border border-[#2a1d15]/20 bg-[#f7f3ee] px-2.5 py-1.5 font-semibold w-1/5">
                    Waktu Buka
                  </td>
                  <td className="border border-[#2a1d15]/20 px-2.5 py-1.5 tabular-nums w-3/10">
                    {new Date(shiftDetail.shift.openedAt).toLocaleString('id-ID')}
                  </td>
                </tr>
                <tr>
                  <td className="border border-[#2a1d15]/20 bg-[#f7f3ee] px-2.5 py-1.5 font-semibold">
                    Perangkat Kasir
                  </td>
                  <td className="border border-[#2a1d15]/20 px-2.5 py-1.5">
                    {shiftDetail.shift.deviceName}
                  </td>
                  <td className="border border-[#2a1d15]/20 bg-[#f7f3ee] px-2.5 py-1.5 font-semibold">
                    Waktu Tutup
                  </td>
                  <td className="border border-[#2a1d15]/20 px-2.5 py-1.5 tabular-nums">
                    {shiftDetail.shift.closedAt
                      ? new Date(shiftDetail.shift.closedAt).toLocaleString('id-ID')
                      : 'Masih Terbuka'}
                  </td>
                </tr>
              </tbody>
            </table>
          </section>

          <div className="grid grid-cols-2 gap-4">
            <section className="print-avoid-break">
              <h2 className="text-[11px] font-bold uppercase tracking-wider text-[#1e130d] mb-1.5">
                II. Rekonsiliasi Kas Laci
              </h2>
              <table className="w-full border border-[#2a1d15]/30 text-[10px] tabular-nums">
                <tbody>
                  <tr>
                    <td className="border border-[#2a1d15]/15 px-2.5 py-1.5">Kas Awal (Modal Laci)</td>
                    <td className="border border-[#2a1d15]/15 px-2.5 py-1.5 text-right font-medium">
                      {formatRp(shiftDetail.shift.openingCash)}
                    </td>
                  </tr>
                  <tr>
                    <td className="border border-[#2a1d15]/15 px-2.5 py-1.5">(+) Penjualan Tunai</td>
                    <td className="border border-[#2a1d15]/15 px-2.5 py-1.5 text-right font-medium">
                      {formatRp(shiftDetail.cashSales)}
                    </td>
                  </tr>
                  <tr>
                    <td className="border border-[#2a1d15]/15 px-2.5 py-1.5">(+) Kas Masuk Shift</td>
                    <td className="border border-[#2a1d15]/15 px-2.5 py-1.5 text-right font-medium">
                      {formatRp(shiftDetail.cashInTotal ?? 0)}
                    </td>
                  </tr>
                  <tr>
                    <td className="border border-[#2a1d15]/15 px-2.5 py-1.5">(-) Kas Keluar Shift</td>
                    <td className="border border-[#2a1d15]/15 px-2.5 py-1.5 text-right font-medium">
                      -{formatRp(shiftDetail.cashOutTotal ?? 0)}
                    </td>
                  </tr>
                  <tr className="bg-[#f3ece4] font-bold">
                    <td className="border border-[#2a1d15]/25 px-2.5 py-1.5">Kas Seharusnya</td>
                    <td className="border border-[#2a1d15]/25 px-2.5 py-1.5 text-right">
                      {formatRp(shiftDetail.expectedCash)}
                    </td>
                  </tr>
                  <tr>
                    <td className="border border-[#2a1d15]/15 px-2.5 py-1.5">Kas Aktual Tutup Shift</td>
                    <td className="border border-[#2a1d15]/15 px-2.5 py-1.5 text-right font-semibold">
                      {shiftDetail.actualCash !== null ? formatRp(shiftDetail.actualCash) : '-'}
                    </td>
                  </tr>
                  <tr className="font-bold">
                    <td className="border border-[#2a1d15]/25 px-2.5 py-1.5">Selisih Kas</td>
                    <td className="border border-[#2a1d15]/25 px-2.5 py-1.5 text-right">
                      {shiftDetail.cashVariance !== null
                        ? `${shiftDetail.cashVariance > 0 ? '+' : ''}${formatRp(shiftDetail.cashVariance)}`
                        : '-'}
                    </td>
                  </tr>
                  {shiftDetail.shift.cashDrop !== null && shiftDetail.shift.cashDrop !== undefined && (
                    <tr>
                      <td className="border border-[#2a1d15]/15 px-2.5 py-1.5">Setor Brankas</td>
                      <td className="border border-[#2a1d15]/15 px-2.5 py-1.5 text-right font-semibold">
                        {formatRp(shiftDetail.shift.cashDrop)}
                      </td>
                    </tr>
                  )}
                  {shiftDetail.shift.leftInDrawer !== null &&
                    shiftDetail.shift.leftInDrawer !== undefined && (
                      <tr>
                        <td className="border border-[#2a1d15]/15 px-2.5 py-1.5">
                          Ditinggal di Laci (Shift Berikutnya)
                        </td>
                        <td className="border border-[#2a1d15]/15 px-2.5 py-1.5 text-right font-semibold">
                          {formatRp(shiftDetail.shift.leftInDrawer)}
                        </td>
                      </tr>
                    )}
                </tbody>
              </table>
            </section>

            <section className="print-avoid-break">
              <h2 className="text-[11px] font-bold uppercase tracking-wider text-[#1e130d] mb-1.5">
                III. Penjualan per Metode Bayar
              </h2>
              <table className="w-full border border-[#2a1d15]/30 text-[10px] tabular-nums">
                <thead>
                  <tr className="bg-[#2a1d15] text-white">
                    <th className="border border-[#2a1d15]/30 px-2.5 py-1.5 text-left">Metode</th>
                    <th className="border border-[#2a1d15]/30 px-2.5 py-1.5 text-right">Transaksi</th>
                    <th className="border border-[#2a1d15]/30 px-2.5 py-1.5 text-right">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {shiftDetail.paymentsByMethod.map((pm) => (
                    <tr key={pm.method}>
                      <td className="border border-[#2a1d15]/15 px-2.5 py-1.5 font-medium">
                        {METHOD_LABELS[pm.method] ?? pm.method.toUpperCase()}
                      </td>
                      <td className="border border-[#2a1d15]/15 px-2.5 py-1.5 text-right">
                        {formatNumber(pm.count)}
                      </td>
                      <td className="border border-[#2a1d15]/15 px-2.5 py-1.5 text-right font-semibold">
                        {formatRp(pm.amount)}
                      </td>
                    </tr>
                  ))}
                  {shiftDetail.paymentsByMethod.length === 0 && (
                    <tr>
                      <td colSpan={3} className="border border-[#2a1d15]/15 px-2.5 py-3 text-center text-[#6b5a4e]">
                        Belum ada pembayaran pada shift ini.
                      </td>
                    </tr>
                  )}
                </tbody>
                <tfoot>
                  <tr className="bg-[#f3ece4] font-bold">
                    <td className="border border-[#2a1d15]/25 px-2.5 py-1.5">TOTAL PENJUALAN</td>
                    <td className="border border-[#2a1d15]/25 px-2.5 py-1.5 text-right">
                      {formatNumber(shiftDetail.orderCount)}
                    </td>
                    <td className="border border-[#2a1d15]/25 px-2.5 py-1.5 text-right">
                      {formatRp(shiftDetail.totalSales)}
                    </td>
                  </tr>
                </tfoot>
              </table>

              {shiftDetail.shift.closeNote && (
                <div className="mt-3 border border-[#2a1d15]/25 p-2.5 bg-[#faf7f4]">
                  <div className="text-[9px] font-bold uppercase text-[#594336]">
                    Catatan Tutup Shift
                  </div>
                  <div className="mt-0.5 text-[10px] text-[#1e130d]">
                    {shiftDetail.shift.closeNote}
                  </div>
                </div>
              )}
            </section>
          </div>

          {(shiftDetail.cashMovements?.length ?? 0) > 0 && (
            <section className="print-avoid-break">
              <h2 className="text-[11px] font-bold uppercase tracking-wider text-[#1e130d] mb-1.5">
                IV. Rincian Kas Masuk / Keluar Tengah Shift
              </h2>
              <table className="w-full border border-[#2a1d15]/30 text-[10px] tabular-nums">
                <thead>
                  <tr className="bg-[#f3ece4]">
                    <th className="border border-[#2a1d15]/20 px-2.5 py-1.5 text-left">Waktu</th>
                    <th className="border border-[#2a1d15]/20 px-2.5 py-1.5 text-left">Jenis</th>
                    <th className="border border-[#2a1d15]/20 px-2.5 py-1.5 text-left">Keterangan</th>
                    <th className="border border-[#2a1d15]/20 px-2.5 py-1.5 text-left">Petugas</th>
                    <th className="border border-[#2a1d15]/20 px-2.5 py-1.5 text-right">Nominal</th>
                  </tr>
                </thead>
                <tbody>
                  {shiftDetail.cashMovements!.map((mv) => (
                    <tr key={mv.id}>
                      <td className="border border-[#2a1d15]/15 px-2.5 py-1">
                        {new Date(mv.createdAt).toLocaleTimeString('id-ID', {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </td>
                      <td className="border border-[#2a1d15]/15 px-2.5 py-1">
                        {mv.type === 'in' ? 'Kas Masuk' : 'Kas Keluar'}
                      </td>
                      <td className="border border-[#2a1d15]/15 px-2.5 py-1">{mv.reason}</td>
                      <td className="border border-[#2a1d15]/15 px-2.5 py-1">{mv.userName}</td>
                      <td className="border border-[#2a1d15]/15 px-2.5 py-1 text-right font-semibold">
                        {mv.type === 'in' ? '+' : '-'}
                        {formatRp(mv.amount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}
        </div>
      )}

      {/* ==================== TAB 5: PAJAK PBJT BULANAN ==================== */}
      {tab === 'tax' && (
        <div className="space-y-3">
          <table className="w-full border border-[#2a1d15]/30 text-[9.5px] tabular-nums">
            <thead>
              <tr className="bg-[#2a1d15] text-white">
                <th className="border border-[#2a1d15]/30 px-2 py-1.5 text-left">Bulan</th>
                <th className="border border-[#2a1d15]/30 px-1.5 py-1.5 text-right">Pesanan</th>
                <th className="border border-[#2a1d15]/30 px-2 py-1.5 text-right">Omzet Bruto</th>
                <th className="border border-[#2a1d15]/30 px-2 py-1.5 text-right">Service</th>
                <th className="border border-[#2a1d15]/30 px-2 py-1.5 text-right">PBJT F&amp;B</th>
                <th className="border border-[#2a1d15]/30 px-2 py-1.5 text-right">PBJT Hiburan</th>
                <th className="border border-[#2a1d15]/30 px-2 py-1.5 text-right">PBJT Khusus</th>
                <th className="border border-[#2a1d15]/30 px-2 py-1.5 text-right">Total PBJT</th>
              </tr>
            </thead>
            <tbody>
              {taxMonths.map((m, idx) => (
                <tr key={m.month} className={idx % 2 === 1 ? 'bg-[#faf7f4]' : ''}>
                  <td className="border border-[#2a1d15]/15 px-2 py-1.5 font-medium">{m.label}</td>
                  <td className="border border-[#2a1d15]/15 px-1.5 py-1.5 text-right">
                    {formatNumber(m.orderCount)}
                  </td>
                  <td className="border border-[#2a1d15]/15 px-2 py-1.5 text-right">
                    {formatRp(m.grossRevenue)}
                  </td>
                  <td className="border border-[#2a1d15]/15 px-2 py-1.5 text-right">
                    {formatRp(m.service)}
                  </td>
                  <td className="border border-[#2a1d15]/15 px-2 py-1.5 text-right">
                    {formatRp(m.pbjtFnb)}
                  </td>
                  <td className="border border-[#2a1d15]/15 px-2 py-1.5 text-right">
                    {formatRp(m.pbjtHiburan)}
                  </td>
                  <td className="border border-[#2a1d15]/15 px-2 py-1.5 text-right">
                    {formatRp(m.pbjtHiburanKhusus)}
                  </td>
                  <td className="border border-[#2a1d15]/15 px-2 py-1.5 text-right font-semibold">
                    {formatRp(m.totalTax)}
                  </td>
                </tr>
              ))}
            </tbody>
            {taxAnnual && (
              <tfoot>
                <tr className="bg-[#f3ece4] font-bold">
                  <td className="border border-[#2a1d15]/25 px-2 py-1.5">TOTAL {taxYear}</td>
                  <td className="border border-[#2a1d15]/25 px-1.5 py-1.5 text-right">
                    {formatNumber(taxAnnual.orderCount)}
                  </td>
                  <td className="border border-[#2a1d15]/25 px-2 py-1.5 text-right">
                    {formatRp(taxAnnual.grossRevenue)}
                  </td>
                  <td className="border border-[#2a1d15]/25 px-2 py-1.5 text-right">
                    {formatRp(taxAnnual.service)}
                  </td>
                  <td className="border border-[#2a1d15]/25 px-2 py-1.5 text-right">
                    {formatRp(taxAnnual.pbjtFnb)}
                  </td>
                  <td className="border border-[#2a1d15]/25 px-2 py-1.5 text-right">
                    {formatRp(taxAnnual.pbjtHiburan)}
                  </td>
                  <td className="border border-[#2a1d15]/25 px-2 py-1.5 text-right">
                    {formatRp(taxAnnual.pbjtHiburanKhusus)}
                  </td>
                  <td className="border border-[#2a1d15]/25 px-2 py-1.5 text-right">
                    {formatRp(taxAnnual.totalTax)}
                  </td>
                </tr>
              </tfoot>
            )}
          </table>

          <p className="text-[9px] text-[#594336] border border-[#2a1d15]/20 bg-[#faf7f4] px-3 py-2">
            <strong>Catatan:</strong> Rekapitulasi ini merupakan dokumen internal operasional{' '}
            {outletName} sebagai bahan bantu pelaporan PBJT daerah dan acuan omzet bruto PPh Final
            UMKM, bukan merupakan bukti pelaporan atau konsultasi pajak resmi.
          </p>
        </div>
      )}

      {/* 3. BLOK PENGESAHAN / TANDA TANGAN RESMI */}
      <footer className="mt-8 pt-4 border-t border-[#2a1d15]/25 print-avoid-break">
        <div className="grid grid-cols-2 gap-12 text-center text-[10px]">
          <div>
            <div className="text-[#594336]">Dibuat oleh,</div>
            <div className="h-16" />
            <div className="border-t border-[#1e130d]/60 pt-1 mx-6 font-semibold text-[#1e130d]">
              Manajer / Operasional Outlet
            </div>
          </div>
          <div>
            <div className="text-[#594336]">Diperiksa &amp; Disetujui oleh,</div>
            <div className="h-16" />
            <div className="border-t border-[#1e130d]/60 pt-1 mx-6 font-semibold text-[#1e130d]">
              Pemilik {outletName}
            </div>
          </div>
        </div>
        <div className="mt-6 text-center text-[8.5px] text-[#7a685c]">
          Dokumen dicetak otomatis oleh Sistem Operasional {outletName} · {docNumber}
        </div>
      </footer>
    </article>
  );
};
