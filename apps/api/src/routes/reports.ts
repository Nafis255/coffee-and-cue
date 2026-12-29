import { randomUUID } from 'node:crypto';
import type { Context, Hono } from 'hono';
import { z } from 'zod';
import { and, asc, desc, eq, gte, inArray, isNull, lt, ne, or, sql } from 'drizzle-orm';
import {
  activityLogs,
  devices,
  ingredients,
  menuItems,
  orderItems,
  orders,
  payments,
  playTables,
  shiftCashMovements,
  shifts,
  stockMovements,
  tableSessions,
  users,
} from '@coffee-and-cue/db';
import {
  can,
  type PermissionAction,
  type TaxCategory,
  type TaxCategoryBreakdown,
} from '@coffee-and-cue/shared';
import { ApiError } from '../errors.js';
import { recordStockMovementsForOrder, type AppDb } from '../sync-engine.js';
import { loadBusinessHoursSpanHours } from '../settings-helpers.js';
import type { RealtimeEventBus } from '../realtime.js';

export interface ReportsDeps {
  db: AppDb;
  realtimeBus: RealtimeEventBus;
  requireAdminAuth: (c: Context) => Promise<typeof users.$inferSelect>;
  getNow: () => Date;
}

const WITA_OFFSET_MS = 8 * 60 * 60 * 1000;
const OP_DAY_START_HOUR = 6; // 06:00 WITA
const OP_DAY_SHIFT_MS = (8 - OP_DAY_START_HOUR) * 60 * 60 * 1000; // +2h from UTC
const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_REPORT_SPAN_DAYS = 366;
const IN_ARRAY_CHUNK_SIZE = 2000;
const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function parseKeysetCursor(raw: string): { date: Date; id: string | null } {
  const sepIdx = raw.indexOf('|');
  const isoPart = sepIdx >= 0 ? raw.slice(0, sepIdx) : raw;
  const idPart = sepIdx >= 0 ? raw.slice(sepIdx + 1) : null;
  const date = new Date(isoPart);
  if (Number.isNaN(date.getTime()) || (idPart !== null && !UUID_RE.test(idPart))) {
    throw new ApiError('VALIDATION_FAILED', 400, 'Cursor tidak valid');
  }
  return { date, id: idPart };
}

function escapeLikePattern(raw: string): string {
  return raw.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

async function fetchInChunks<T>(
  ids: string[],
  fetcher: (chunk: string[]) => Promise<T[]>,
  chunkSize = IN_ARRAY_CHUNK_SIZE
): Promise<T[]> {
  if (ids.length === 0) return [];
  if (ids.length <= chunkSize) return fetcher(ids);
  const out: T[] = [];
  for (let i = 0; i < ids.length; i += chunkSize) {
    const part = await fetcher(ids.slice(i, i + chunkSize));
    out.push(...part);
  }
  return out;
}

const MONTH_LABELS_ID = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'Mei',
  'Jun',
  'Jul',
  'Agu',
  'Sep',
  'Okt',
  'Nov',
  'Des',
];

const voidOrderBodySchema = z.object({
  reason: z.string().trim().min(1),
});

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/** Converts a Date to its WITA operational day key (YYYY-MM-DD, boundary 06:00 WITA). */
export function getOperationalDayKey(date: Date): string {
  const shifted = new Date(date.getTime() + OP_DAY_SHIFT_MS);
  return `${shifted.getUTCFullYear()}-${pad2(shifted.getUTCMonth() + 1)}-${pad2(shifted.getUTCDate())}`;
}

/** Returns inclusive UTC Date for start of operational day YYYY-MM-DD (06:00 WITA). */
function operationalDayStart(dateKey: string): Date {
  const [y = 1970, m = 1, d = 1] = dateKey.split('-').map(Number);
  // YYYY-MM-DD 06:00+08:00 == YYYY-MM-DD 00:00Z - 2h
  return new Date(Date.UTC(y, m - 1, d, 0, 0, 0) - OP_DAY_SHIFT_MS);
}

/** Adds whole days to a YYYY-MM-DD key. */
function addDaysToKey(dateKey: string, deltaDays: number): string {
  const [y = 1970, m = 1, d = 1] = dateKey.split('-').map(Number);
  const next = new Date(Date.UTC(y, m - 1, d + deltaDays, 0, 0, 0));
  return `${next.getUTCFullYear()}-${pad2(next.getUTCMonth() + 1)}-${pad2(next.getUTCDate())}`;
}

function diffDaysInclusive(fromKey: string, toKey: string): number {
  const start = operationalDayStart(fromKey).getTime();
  const end = operationalDayStart(toKey).getTime();
  return Math.round((end - start) / DAY_MS) + 1;
}

function parseDateRange(
  fromParam: string | undefined,
  toParam: string | undefined,
  now: Date,
  defaultSpanDays: number
): { from: string; to: string; startDate: Date; endDate: Date; spanDays: number } {
  const todayKey = getOperationalDayKey(now);
  const to = toParam && toParam.trim() ? toParam.trim() : todayKey;
  const from =
    fromParam && fromParam.trim()
      ? fromParam.trim()
      : addDaysToKey(to, -(defaultSpanDays - 1));

  if (!DATE_KEY_RE.test(from) || !DATE_KEY_RE.test(to)) {
    throw new ApiError('VALIDATION_FAILED', 400, 'Format tanggal harus YYYY-MM-DD');
  }
  if (from > to) {
    throw new ApiError('VALIDATION_FAILED', 400, 'Tanggal mulai tidak boleh setelah tanggal akhir');
  }

  const startDate = operationalDayStart(from);
  const endDate = operationalDayStart(addDaysToKey(to, 1));
  const spanDays = diffDaysInclusive(from, to);
  if (spanDays > MAX_REPORT_SPAN_DAYS) {
    throw new ApiError(
      'VALIDATION_FAILED',
      400,
      `Rentang tanggal laporan maksimal ${MAX_REPORT_SPAN_DAYS} hari`
    );
  }
  return { from, to, startDate, endDate, spanDays };
}

function getWitaParts(date: Date): { hour: number; dayOfWeek: number } {
  const wita = new Date(date.getTime() + WITA_OFFSET_MS);
  return {
    hour: wita.getUTCHours(),
    dayOfWeek: wita.getUTCDay(), // 0 = Sun ... 6 = Sat
  };
}

function getIsoWeekKey(dateKey: string): string {
  const [y = 1970, m = 1, d = 1] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const dayNum = dt.getUTCDay() || 7;
  dt.setUTCDate(dt.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(dt.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((dt.getTime() - yearStart.getTime()) / DAY_MS + 1) / 7);
  return `${dt.getUTCFullYear()}-W${pad2(weekNo)}`;
}

function pctDelta(current: number, previous: number): number | null {
  if (previous === 0) {
    return current === 0 ? 0 : null;
  }
  return Math.round(((current - previous) / previous) * 1000) / 10;
}

export function csvEscape(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') {
    return Number.isFinite(value) ? String(value) : '';
  }
  if (typeof value === 'boolean') {
    return String(value);
  }
  let raw = String(value);
  if (/^[=+\-@\t\r]/.test(raw) || /^\s+[=+\-@]/.test(raw)) {
    raw = `'${raw}`;
  }
  if (/[",\r\n]/.test(raw)) {
    return `"${raw.replace(/"/g, '""')}"`;
  }
  return raw;
}

function buildCsv(headers: string[], rows: Array<Array<unknown>>): string {
  const lines = [headers.map(csvEscape).join(',')];
  for (const row of rows) {
    lines.push(row.map(csvEscape).join(','));
  }
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

function parseTaxBreakdown(raw: unknown): TaxCategoryBreakdown[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (item): item is TaxCategoryBreakdown =>
      typeof item === 'object' &&
      item !== null &&
      typeof (item as Record<string, unknown>).category === 'string' &&
      typeof (item as Record<string, unknown>).tax === 'number'
  );
}

async function getOperatingHoursPerDay(db: AppDb): Promise<number> {
  return loadBusinessHoursSpanHours(db);
}

export function registerReportsRoutes(app: Hono, deps: ReportsDeps) {
  const { db, realtimeBus, requireAdminAuth, getNow } = deps;

  async function requirePerm(c: Context, action: PermissionAction) {
    const user = await requireAdminAuth(c);
    if (!can(user.role, action)) {
      throw new ApiError('FORBIDDEN', 403, 'Anda tidak memiliki izin untuk mengakses laporan ini');
    }
    return user;
  }

  // =========================================================================
  // 1. GET /api/v1/reports/summary
  // =========================================================================
  app.get('/api/v1/reports/summary', async (c) => {
    await requirePerm(c, 'admin:reports');
    const range = parseDateRange(c.req.query('from'), c.req.query('to'), getNow(), 1);
    // PRD RPT-01: Single operational day compares against same day last week (H-7);
    // multi-day range compares against immediately preceding window of equal length.
    const prevFrom =
      range.spanDays === 1
        ? addDaysToKey(range.from, -7)
        : addDaysToKey(range.from, -range.spanDays);
    const prevTo =
      range.spanDays === 1 ? prevFrom : addDaysToKey(range.from, -1);
    const prevStart = operationalDayStart(prevFrom);
    const prevEnd = operationalDayStart(addDaysToKey(prevTo, 1));

    const aggregateWindow = async (start: Date, end: Date) => {
      const [orderStatusAgg, itemAgg, sessionAgg, paymentAgg] = await Promise.all([
        db
          .select({
            status: orders.status,
            orderCount: sql<number>`COUNT(*)::int`,
            revenue: sql<string | number>`COALESCE(SUM(${orders.total}), 0)::bigint`,
            subtotal: sql<string | number>`COALESCE(SUM(${orders.subtotal}), 0)::bigint`,
            discount: sql<string | number>`COALESCE(SUM(${orders.discount}), 0)::bigint`,
            service: sql<string | number>`COALESCE(SUM(${orders.service}), 0)::bigint`,
            tax: sql<string | number>`COALESCE(SUM(${orders.tax}), 0)::bigint`,
          })
          .from(orders)
          .where(and(gte(orders.createdAt, start), lt(orders.createdAt, end)))
          .groupBy(orders.status),
        db
          .select({
            fnbRevenue: sql<string | number>`COALESCE(SUM(${orderItems.qty}::bigint * ${orderItems.unitPrice}::bigint), 0)::bigint`,
            totalHpp: sql<string | number>`COALESCE(SUM(${orderItems.qty}::bigint * ${orderItems.unitCost}::bigint), 0)::bigint`,
          })
          .from(orderItems)
          .innerJoin(orders, eq(orderItems.orderId, orders.id))
          .where(
            and(
              eq(orders.status, 'paid'),
              gte(orders.createdAt, start),
              lt(orders.createdAt, end),
              eq(orderItems.status, 'active')
            )
          ),
        db
          .select({
            tableRevenue: sql<string | number>`COALESCE(SUM(${tableSessions.amount}), 0)::bigint`,
          })
          .from(tableSessions)
          .innerJoin(orders, eq(tableSessions.orderId, orders.id))
          .where(and(eq(orders.status, 'paid'), gte(orders.createdAt, start), lt(orders.createdAt, end))),
        db
          .select({
            method: payments.method,
            count: sql<number>`COUNT(*)::int`,
            amount: sql<string | number>`COALESCE(SUM(${payments.amount}), 0)::bigint`,
          })
          .from(payments)
          .innerJoin(orders, eq(payments.orderId, orders.id))
          .where(and(eq(orders.status, 'paid'), gte(orders.createdAt, start), lt(orders.createdAt, end)))
          .groupBy(payments.method),
      ]);

      const paidRow = orderStatusAgg.find((r) => r.status === 'paid');
      const voidRow = orderStatusAgg.find((r) => r.status === 'void');

      const revenue = Number(paidRow?.revenue ?? 0);
      const subtotal = Number(paidRow?.subtotal ?? 0);
      const discount = Number(paidRow?.discount ?? 0);
      const service = Number(paidRow?.service ?? 0);
      const tax = Number(paidRow?.tax ?? 0);
      const orderCount = Number(paidRow?.orderCount ?? 0);
      const avgOrderValue = orderCount > 0 ? Math.round(revenue / orderCount) : 0;

      const fnbRevenue = Number(itemAgg[0]?.fnbRevenue ?? 0);
      const totalHpp = Number(itemAgg[0]?.totalHpp ?? 0);
      const tableRevenue = Number(sessionAgg[0]?.tableRevenue ?? 0);
      const netBeforeTax = Math.max(0, subtotal - discount);
      const grossProfit = netBeforeTax - totalHpp;
      const grossMarginPct =
        netBeforeTax > 0 ? Math.round((grossProfit / netBeforeTax) * 1000) / 10 : 0;

      const paymentBreakdown = paymentAgg
        .map((pm) => ({
          method: String(pm.method),
          count: Number(pm.count ?? 0),
          amount: Number(pm.amount ?? 0),
        }))
        .sort((a, b) => b.amount - a.amount);

      return {
        revenue,
        subtotal,
        discount,
        service,
        tax,
        orderCount,
        avgOrderValue,
        fnbRevenue,
        tableRevenue,
        totalHpp,
        grossProfit,
        grossMarginPct,
        voidCount: Number(voidRow?.orderCount ?? 0),
        voidAmount: Number(voidRow?.revenue ?? 0),
        paymentBreakdown,
      };
    };

    const [current, previous, tableCountRows, activeSessionCountRows, ingStockRows] =
      await Promise.all([
        aggregateWindow(range.startDate, range.endDate),
        aggregateWindow(prevStart, prevEnd),
        db
          .select({ total: sql<number>`COUNT(*)::int` })
          .from(playTables)
          .where(and(eq(playTables.active, true), isNull(playTables.deletedAt))),
        db
          .select({ total: sql<number>`COUNT(*)::int` })
          .from(tableSessions)
          .where(isNull(tableSessions.endedAt)),
        db
          .select({
            id: ingredients.id,
            minStock: ingredients.minStock,
            balance: sql<number>`COALESCE(SUM(${stockMovements.qty}), 0)::double precision`,
          })
          .from(ingredients)
          .leftJoin(stockMovements, eq(stockMovements.ingredientId, ingredients.id))
          .where(isNull(ingredients.deletedAt))
          .groupBy(ingredients.id, ingredients.minStock),
      ]);

    const totalTableCount = Number(tableCountRows[0]?.total ?? 0);
    const activeTableCount = Number(activeSessionCountRows[0]?.total ?? 0);
    const lowStockCount = ingStockRows.filter(
      (ing) => Number(ing.balance ?? 0) <= ing.minStock
    ).length;

    if (c.req.query('format') === 'csv') {
      const csv = buildCsv(
        ['Metrik', 'Periode Ini', 'Periode Sebelumnya'],
        [
          ['Rentang', `${range.from} s/d ${range.to}`, `${prevFrom} s/d ${prevTo}`],
          ['Omzet (Rp)', current.revenue, previous.revenue],
          ['Subtotal (Rp)', current.subtotal, previous.subtotal],
          ['Diskon (Rp)', current.discount, previous.discount],
          ['Service Charge (Rp)', current.service, previous.service],
          ['PBJT (Rp)', current.tax, previous.tax],
          ['Jumlah Pesanan', current.orderCount, previous.orderCount],
          ['Rata-rata Pesanan (Rp)', current.avgOrderValue, previous.avgOrderValue],
          ['Pendapatan F&B (Rp)', current.fnbRevenue, previous.fnbRevenue],
          ['Pendapatan Meja Biliar (Rp)', current.tableRevenue, previous.tableRevenue],
          ['Total HPP (Rp)', current.totalHpp, previous.totalHpp],
          ['Laba Kotor (Rp)', current.grossProfit, previous.grossProfit],
          ['Margin Kotor (%)', current.grossMarginPct, previous.grossMarginPct],
          ['Pesanan Void', current.voidCount, previous.voidCount],
        ]
      );
      return c.body(csv, 200, {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="ringkasan-${range.from}-${range.to}.csv"`,
      });
    }

    return c.json({
      period: { from: range.from, to: range.to, spanDays: range.spanDays },
      ...current,
      live: {
        activeTableCount,
        totalTableCount,
        lowStockCount,
      },
      previousPeriod: {
        from: prevFrom,
        to: prevTo,
        revenue: previous.revenue,
        orderCount: previous.orderCount,
        avgOrderValue: previous.avgOrderValue,
        fnbRevenue: previous.fnbRevenue,
        tableRevenue: previous.tableRevenue,
      },
      comparison: {
        revenueDeltaPct: pctDelta(current.revenue, previous.revenue),
        orderCountDeltaPct: pctDelta(current.orderCount, previous.orderCount),
        avgOrderValueDeltaPct: pctDelta(current.avgOrderValue, previous.avgOrderValue),
      },
    });
  });

  // =========================================================================
  // 2. GET /api/v1/reports/sales-trend
  // =========================================================================
  app.get('/api/v1/reports/sales-trend', async (c) => {
    await requirePerm(c, 'admin:reports');
    const range = parseDateRange(c.req.query('from'), c.req.query('to'), getNow(), 7);
    const granularityRaw = (c.req.query('granularity') ?? 'day').toLowerCase();
    if (!['day', 'week', 'month'].includes(granularityRaw)) {
      throw new ApiError('VALIDATION_FAILED', 400, 'Granularity harus day, week, atau month');
    }
    const granularity = granularityRaw as 'day' | 'week' | 'month';

    const paidOrders = await db
      .select()
      .from(orders)
      .where(
        and(
          eq(orders.status, 'paid'),
          gte(orders.createdAt, range.startDate),
          lt(orders.createdAt, range.endDate)
        )
      );

    const paidIds = paidOrders.map((o) => o.id);
    const [paidItems, paidSessions] =
      paidIds.length > 0
        ? await Promise.all([
            fetchInChunks(paidIds, (chunk) =>
              db
                .select()
                .from(orderItems)
                .where(and(inArray(orderItems.orderId, chunk), eq(orderItems.status, 'active')))
            ),
            fetchInChunks(paidIds, (chunk) =>
              db.select().from(tableSessions).where(inArray(tableSessions.orderId, chunk))
            ),
          ])
        : [[], []];

    const fnbByOrder = new Map<string, number>();
    for (const item of paidItems) {
      fnbByOrder.set(item.orderId, (fnbByOrder.get(item.orderId) ?? 0) + item.qty * item.unitPrice);
    }
    const tableByOrder = new Map<string, number>();
    for (const sess of paidSessions) {
      tableByOrder.set(sess.orderId, (tableByOrder.get(sess.orderId) ?? 0) + sess.amount);
    }

    type BucketPoint = {
      bucket: string;
      revenue: number;
      fnbRevenue: number;
      tableRevenue: number;
      orderCount: number;
      discount: number;
      tax: number;
    };

    const buckets = new Map<string, BucketPoint>();

    if (granularity === 'day') {
      for (let i = 0; i < range.spanDays; i++) {
        const key = addDaysToKey(range.from, i);
        buckets.set(key, {
          bucket: key,
          revenue: 0,
          fnbRevenue: 0,
          tableRevenue: 0,
          orderCount: 0,
          discount: 0,
          tax: 0,
        });
      }
    }

    const orderHeatmapMap = new Map<
      string,
      { dayOfWeek: number; hour: number; orderCount: number; revenue: number }
    >();

    for (const o of paidOrders) {
      const opDay = getOperationalDayKey(o.createdAt);
      const { dayOfWeek, hour } = getWitaParts(o.createdAt);
      const hmKey = `${dayOfWeek}-${hour}`;
      const hmCell = orderHeatmapMap.get(hmKey) ?? { dayOfWeek, hour, orderCount: 0, revenue: 0 };
      hmCell.orderCount += 1;
      hmCell.revenue += o.total;
      orderHeatmapMap.set(hmKey, hmCell);

      const bucketKey =
        granularity === 'day'
          ? opDay
          : granularity === 'week'
            ? getIsoWeekKey(opDay)
            : opDay.slice(0, 7);

      const entry = buckets.get(bucketKey) ?? {
        bucket: bucketKey,
        revenue: 0,
        fnbRevenue: 0,
        tableRevenue: 0,
        orderCount: 0,
        discount: 0,
        tax: 0,
      };
      entry.revenue += o.total;
      entry.fnbRevenue += fnbByOrder.get(o.id) ?? 0;
      entry.tableRevenue += tableByOrder.get(o.id) ?? 0;
      entry.orderCount += 1;
      entry.discount += o.discount;
      entry.tax += o.tax;
      buckets.set(bucketKey, entry);
    }

    const series = Array.from(buckets.values()).sort((a, b) => a.bucket.localeCompare(b.bucket));

    if (c.req.query('format') === 'csv') {
      const csv = buildCsv(
        ['Periode', 'Omzet (Rp)', 'F&B (Rp)', 'Meja Biliar (Rp)', 'Pesanan', 'Diskon (Rp)', 'PBJT (Rp)'],
        series.map((s) => [s.bucket, s.revenue, s.fnbRevenue, s.tableRevenue, s.orderCount, s.discount, s.tax])
      );
      return c.body(csv, 200, {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="tren-penjualan-${range.from}-${range.to}.csv"`,
      });
    }

    const orderHeatmap = Array.from(orderHeatmapMap.values()).sort(
      (a, b) => a.dayOfWeek - b.dayOfWeek || a.hour - b.hour
    );

    return c.json({
      period: { from: range.from, to: range.to },
      granularity,
      series,
      orderHeatmap,
    });
  });

  // =========================================================================
  // 3. GET /api/v1/reports/menu
  // =========================================================================
  app.get('/api/v1/reports/menu', async (c) => {
    await requirePerm(c, 'admin:reports');
    const range = parseDateRange(c.req.query('from'), c.req.query('to'), getNow(), 7);

    const [paidOrders, allMenus] = await Promise.all([
      db
        .select({ id: orders.id })
        .from(orders)
        .where(
          and(
            eq(orders.status, 'paid'),
            gte(orders.createdAt, range.startDate),
            lt(orders.createdAt, range.endDate)
          )
        ),
      db.select().from(menuItems),
    ]);

    const menuById = new Map(allMenus.map((m) => [m.id, m]));
    const paidIds = paidOrders.map((o) => o.id);
    const items =
      paidIds.length > 0
        ? await fetchInChunks(paidIds, (chunk) =>
            db
              .select()
              .from(orderItems)
              .where(and(inArray(orderItems.orderId, chunk), eq(orderItems.status, 'active')))
          )
        : [];

    const agg = new Map<
      string,
      { menuItemId: string; name: string; category: string; qty: number; revenue: number; hpp: number }
    >();

    for (const item of items) {
      const menu = menuById.get(item.menuItemId);
      const cur = agg.get(item.menuItemId) ?? {
        menuItemId: item.menuItemId,
        name: menu?.name ?? item.nameSnapshot,
        category: menu?.category ?? 'Lainnya',
        qty: 0,
        revenue: 0,
        hpp: 0,
      };
      cur.qty += item.qty;
      cur.revenue += item.qty * item.unitPrice;
      cur.hpp += item.qty * item.unitCost;
      agg.set(item.menuItemId, cur);
    }

    const rows = Array.from(agg.values())
      .map((r) => {
        const profit = r.revenue - r.hpp;
        const marginPct = r.revenue > 0 ? Math.round((profit / r.revenue) * 1000) / 10 : 0;
        return { ...r, profit, marginPct };
      })
      .sort((a, b) => b.revenue - a.revenue);

    const totalQty = rows.reduce((s, r) => s + r.qty, 0);
    const totalRevenue = rows.reduce((s, r) => s + r.revenue, 0);
    const totalHpp = rows.reduce((s, r) => s + r.hpp, 0);
    const totalProfit = totalRevenue - totalHpp;
    const totalMarginPct =
      totalRevenue > 0 ? Math.round((totalProfit / totalRevenue) * 1000) / 10 : 0;

    if (c.req.query('format') === 'csv') {
      const csv = buildCsv(
        ['Menu', 'Kategori', 'Qty', 'Penjualan (Rp)', 'HPP (Rp)', 'Laba Kotor (Rp)', 'Margin (%)'],
        rows.map((r) => [r.name, r.category, r.qty, r.revenue, r.hpp, r.profit, r.marginPct])
      );
      return c.body(csv, 200, {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="laporan-menu-${range.from}-${range.to}.csv"`,
      });
    }

    return c.json({
      period: { from: range.from, to: range.to },
      items: rows,
      totals: {
        qty: totalQty,
        revenue: totalRevenue,
        hpp: totalHpp,
        profit: totalProfit,
        marginPct: totalMarginPct,
      },
    });
  });

  // =========================================================================
  // 4. GET /api/v1/reports/tables
  // =========================================================================
  app.get('/api/v1/reports/tables', async (c) => {
    await requirePerm(c, 'admin:reports');
    const range = parseDateRange(c.req.query('from'), c.req.query('to'), getNow(), 7);
    const now = getNow();

    const [tables, allSessions, operatingHoursPerDay] = await Promise.all([
      db.select().from(playTables).where(isNull(playTables.deletedAt)),
      db
        .select({
          session: tableSessions,
          orderStatus: orders.status,
        })
        .from(tableSessions)
        .innerJoin(orders, eq(tableSessions.orderId, orders.id))
        .where(
          and(
            lt(tableSessions.startedAt, range.endDate),
            gte(tableSessions.startedAt, new Date(range.startDate.getTime() - DAY_MS))
          )
        ),
      getOperatingHoursPerDay(db),
    ]);

    const availableMinutesPerTable = Math.max(1, range.spanDays * operatingHoursPerDay * 60);

    const perTable = new Map<
      string,
      {
        tableId: string;
        code: string;
        type: string;
        sessionCount: number;
        totalMinutes: number;
        revenue: number;
      }
    >();
    for (const t of tables) {
      perTable.set(t.id, {
        tableId: t.id,
        code: t.code,
        type: t.type,
        sessionCount: 0,
        totalMinutes: 0,
        revenue: 0,
      });
    }

    const heatmapMap = new Map<string, { dayOfWeek: number; hour: number; sessionCount: number; occupiedMinutes: number }>();

    for (const row of allSessions) {
      if (row.orderStatus === 'void') continue;
      const s = row.session;
      const effectiveEnd = s.endedAt ?? now;
      if (effectiveEnd <= range.startDate || s.startedAt >= range.endDate) continue;

      const clampedStart = new Date(Math.max(s.startedAt.getTime(), range.startDate.getTime()));
      const clampedEnd = new Date(Math.min(effectiveEnd.getTime(), range.endDate.getTime()));
      const minutes = Math.max(0, Math.round((clampedEnd.getTime() - clampedStart.getTime()) / 60000));

      const agg = perTable.get(s.tableId);
      if (agg) {
        agg.sessionCount += 1;
        agg.totalMinutes += minutes;
        // M-04: Only count realized revenue from settled ('paid') orders
        if (row.orderStatus === 'paid') {
          agg.revenue += s.amount;
        }
      }

      // Distribute occupied minutes across hourly heatmap buckets (WITA)
      let cursorMs = clampedStart.getTime();
      const endMs = clampedEnd.getTime();
      while (cursorMs < endMs) {
        const nextHourMs = Math.min(endMs, Math.floor(cursorMs / 3600000) * 3600000 + 3600000);
        const { dayOfWeek, hour } = getWitaParts(new Date(cursorMs));
        const key = `${dayOfWeek}-${hour}`;
        const cell = heatmapMap.get(key) ?? { dayOfWeek, hour, sessionCount: 0, occupiedMinutes: 0 };
        cell.occupiedMinutes += Math.round((nextHourMs - cursorMs) / 60000);
        if (cursorMs === clampedStart.getTime()) {
          cell.sessionCount += 1;
        }
        heatmapMap.set(key, cell);
        cursorMs = nextHourMs;
      }
    }

    const tableRows = Array.from(perTable.values())
      .map((t) => ({
        ...t,
        occupancyPct: Math.min(
          100,
          Math.round((t.totalMinutes / availableMinutesPerTable) * 1000) / 10
        ),
      }))
      .sort((a, b) => a.code.localeCompare(b.code));

    const heatmap = Array.from(heatmapMap.values()).sort(
      (a, b) => a.dayOfWeek - b.dayOfWeek || a.hour - b.hour
    );

    if (c.req.query('format') === 'csv') {
      const csv = buildCsv(
        ['Kode Meja', 'Tipe', 'Jumlah Sesi', 'Total Menit', 'Okupansi (%)', 'Pendapatan (Rp)'],
        tableRows.map((t) => [t.code, t.type, t.sessionCount, t.totalMinutes, t.occupancyPct, t.revenue])
      );
      return c.body(csv, 200, {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="laporan-meja-${range.from}-${range.to}.csv"`,
      });
    }

    return c.json({
      period: { from: range.from, to: range.to },
      operatingHoursPerDay,
      tables: tableRows,
      heatmap,
    });
  });

  // =========================================================================
  // 5. GET /api/v1/reports/shifts & GET /api/v1/reports/shifts/:id
  // =========================================================================
  app.get('/api/v1/reports/shifts', async (c) => {
    await requirePerm(c, 'admin:reports');
    const limit = Math.min(100, Math.max(1, Number(c.req.query('limit') ?? 30) || 30));

    const [shiftRows, allUsers, allDevices] = await Promise.all([
      db.select().from(shifts).orderBy(desc(shifts.openedAt)).limit(limit),
      db.select().from(users),
      db.select().from(devices),
    ]);

    const userMap = new Map(allUsers.map((u) => [u.id, u]));
    const deviceMap = new Map(allDevices.map((d) => [d.id, d]));

    return c.json({
      shifts: shiftRows.map((s) => ({
        id: s.id,
        userId: s.userId,
        cashierName: userMap.get(s.userId)?.name ?? 'Kasir',
        deviceId: s.deviceId,
        deviceName: deviceMap.get(s.deviceId)?.name ?? 'Perangkat',
        openedAt: s.openedAt.toISOString(),
        closedAt: s.closedAt ? s.closedAt.toISOString() : null,
        openingCash: s.openingCash,
        closingCash: s.closingCash,
        leftInDrawer: s.leftInDrawer,
        cashDrop: s.cashDrop,
        closeNote: s.closeNote,
      })),
    });
  });

  app.get('/api/v1/reports/shifts/:id', async (c) => {
    await requirePerm(c, 'admin:reports');
    const shiftId = c.req.param('id');
    const [shift] = await db.select().from(shifts).where(eq(shifts.id, shiftId)).limit(1);
    if (!shift) {
      throw new ApiError('NOT_FOUND', 404, 'Shift tidak ditemukan');
    }

    const [allUsers, [device], shiftOrders, shiftPayments, cashMovementRows] = await Promise.all([
      db.select({ id: users.id, name: users.name }).from(users),
      db.select().from(devices).where(eq(devices.id, shift.deviceId)).limit(1),
      db.select().from(orders).where(eq(orders.shiftId, shiftId)),
      db.select().from(payments).where(eq(payments.shiftId, shiftId)),
      db
        .select()
        .from(shiftCashMovements)
        .where(and(eq(shiftCashMovements.shiftId, shiftId), isNull(shiftCashMovements.deletedAt)))
        .orderBy(asc(shiftCashMovements.createdAt)),
    ]);

    const userNameById = new Map(allUsers.map((u) => [u.id, u.name]));
    const paidOrderIds = new Set(shiftOrders.filter((o) => o.status === 'paid').map((o) => o.id));
    const externalOrderIds = Array.from(
      new Set(
        shiftPayments
          .map((pm) => pm.orderId)
          .filter((oid) => !shiftOrders.some((o) => o.id === oid))
      )
    );
    if (externalOrderIds.length > 0) {
      const extOrders = await db
        .select({ id: orders.id, status: orders.status })
        .from(orders)
        .where(inArray(orders.id, externalOrderIds));
      for (const eo of extOrders) {
        if (eo.status === 'paid') paidOrderIds.add(eo.id);
      }
    }

    const voidCount = shiftOrders.filter((o) => o.status === 'void').length;
    const openCount = shiftOrders.filter((o) => o.status === 'open').length;

    const methodMap = new Map<string, { method: string; count: number; amount: number }>();
    let cashSales = 0;
    let totalSales = 0;

    for (const pm of shiftPayments) {
      if (!paidOrderIds.has(pm.orderId)) continue;
      const cur = methodMap.get(pm.method) ?? { method: pm.method, count: 0, amount: 0 };
      cur.count += 1;
      cur.amount += pm.amount;
      methodMap.set(pm.method, cur);
      totalSales += pm.amount;
      if (pm.method === 'cash') cashSales += pm.amount;
    }

    let cashInTotal = 0;
    let cashOutTotal = 0;
    const cashMovements = cashMovementRows.map((mv) => {
      if (mv.type === 'in') cashInTotal += mv.amount;
      else cashOutTotal += mv.amount;
      return {
        id: mv.id,
        type: mv.type as 'in' | 'out',
        amount: mv.amount,
        reason: mv.reason,
        userName: userNameById.get(mv.userId) ?? 'Kasir',
        createdAt: mv.createdAt.toISOString(),
      };
    });

    const expectedCash = shift.openingCash + cashSales + cashInTotal - cashOutTotal;
    const actualCash = shift.closingCash;
    const cashVariance = actualCash !== null ? actualCash - expectedCash : null;
    const paymentsByMethod = Array.from(methodMap.values()).sort((a, b) => b.amount - a.amount);

    if (c.req.query('format') === 'csv') {
      const csv = buildCsv(
        ['Metode Pembayaran', 'Jumlah Transaksi', 'Total (Rp)'],
        [
          ...paymentsByMethod.map((m) => [m.method, m.count, m.amount]),
          ['Kas Awal', '', shift.openingCash],
          ['Kas Masuk Shift', '', cashInTotal],
          ['Kas Keluar Shift', '', -cashOutTotal],
          ['Kas Seharusnya', '', expectedCash],
          ['Kas Aktual', '', actualCash ?? ''],
          ['Selisih Kas', '', cashVariance ?? ''],
          ['Setor Brankas', '', shift.cashDrop ?? ''],
          ['Ditinggal di Laci', '', shift.leftInDrawer ?? ''],
        ]
      );
      return c.body(csv, 200, {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="laporan-shift-${shift.id.slice(0, 8)}.csv"`,
      });
    }

    return c.json({
      shift: {
        id: shift.id,
        userId: shift.userId,
        cashierName: userNameById.get(shift.userId) ?? 'Kasir',
        deviceId: shift.deviceId,
        deviceName: device?.name ?? 'Perangkat',
        openedAt: shift.openedAt.toISOString(),
        closedAt: shift.closedAt ? shift.closedAt.toISOString() : null,
        openingCash: shift.openingCash,
        closingCash: shift.closingCash,
        leftInDrawer: shift.leftInDrawer,
        cashDrop: shift.cashDrop,
        closeNote: shift.closeNote,
      },
      orderCount: paidOrderIds.size,
      openCount,
      voidCount,
      totalSales,
      cashSales,
      cashInTotal,
      cashOutTotal,
      cashMovements,
      expectedCash,
      actualCash,
      cashVariance,
      paymentsByMethod,
    });
  });

  // =========================================================================
  // 6. GET /api/v1/reports/monthly-tax (RPT-08)
  // =========================================================================
  app.get('/api/v1/reports/monthly-tax', async (c) => {
    await requirePerm(c, 'admin:reports');
    const defaultYear = Number(getOperationalDayKey(getNow()).slice(0, 4));
    const yearParam = c.req.query('year');
    const year = yearParam ? Number(yearParam) : defaultYear;
    if (!Number.isInteger(year) || year < 2020 || year > 2100) {
      throw new ApiError('VALIDATION_FAILED', 400, 'Parameter year tidak valid');
    }

    const startDate = operationalDayStart(`${year}-01-01`);
    const endDate = operationalDayStart(`${year + 1}-01-01`);

    const paidOrders = await db
      .select()
      .from(orders)
      .where(
        and(
          eq(orders.status, 'paid'),
          gte(orders.createdAt, startDate),
          lt(orders.createdAt, endDate)
        )
      );

    type CategoryTotals = { base: number; service: number; tax: number };
    const months = Array.from({ length: 12 }, (_, idx) => ({
      month: idx + 1,
      label: MONTH_LABELS_ID[idx],
      orderCount: 0,
      grossRevenue: 0,
      discount: 0,
      netBase: 0,
      service: 0,
      pbjtFnb: 0,
      pbjtHiburan: 0,
      pbjtHiburanKhusus: 0,
      totalTax: 0,
      totalRevenue: 0,
      byCategory: {
        fnb: { base: 0, service: 0, tax: 0 } as CategoryTotals,
        hiburan: { base: 0, service: 0, tax: 0 } as CategoryTotals,
        hiburan_khusus: { base: 0, service: 0, tax: 0 } as CategoryTotals,
      } as Record<TaxCategory, CategoryTotals>,
    }));

    for (const o of paidOrders) {
      const opDay = getOperationalDayKey(o.createdAt);
      const monthIdx = Number(opDay.slice(5, 7)) - 1;
      const bucket = months[monthIdx];
      if (!bucket) continue;

      bucket.orderCount += 1;
      bucket.grossRevenue += o.subtotal;
      bucket.discount += o.discount;
      bucket.netBase += Math.max(0, o.subtotal - o.discount);
      bucket.service += o.service;
      bucket.totalTax += o.tax;
      bucket.totalRevenue += o.total;

      const breakdown = parseTaxBreakdown(o.taxBreakdown);
      for (const b of breakdown) {
        const cat = bucket.byCategory[b.category];
        if (cat) {
          cat.base += b.base;
          cat.service += b.service;
          cat.tax += b.tax;
        }
        if (b.category === 'fnb') bucket.pbjtFnb += b.tax;
        else if (b.category === 'hiburan') bucket.pbjtHiburan += b.tax;
        else if (b.category === 'hiburan_khusus') bucket.pbjtHiburanKhusus += b.tax;
      }
    }

    const annualTotals = months.reduce(
      (acc, m) => {
        acc.orderCount += m.orderCount;
        acc.grossRevenue += m.grossRevenue;
        acc.discount += m.discount;
        acc.netBase += m.netBase;
        acc.service += m.service;
        acc.pbjtFnb += m.pbjtFnb;
        acc.pbjtHiburan += m.pbjtHiburan;
        acc.pbjtHiburanKhusus += m.pbjtHiburanKhusus;
        acc.totalTax += m.totalTax;
        acc.totalRevenue += m.totalRevenue;
        return acc;
      },
      {
        orderCount: 0,
        grossRevenue: 0,
        discount: 0,
        netBase: 0,
        service: 0,
        pbjtFnb: 0,
        pbjtHiburan: 0,
        pbjtHiburanKhusus: 0,
        totalTax: 0,
        totalRevenue: 0,
      }
    );

    if (c.req.query('format') === 'csv') {
      const csv = buildCsv(
        [
          'Bulan',
          'Pesanan',
          'Omzet Bruto (Rp)',
          'Diskon (Rp)',
          'Service Charge (Rp)',
          'PBJT F&B (Rp)',
          'PBJT Hiburan (Rp)',
          'PBJT Hiburan Khusus (Rp)',
          'Total PBJT (Rp)',
          'Total Tagihan (Rp)',
        ],
        [
          ...months.map((m) => [
            `${m.label} ${year}`,
            m.orderCount,
            m.grossRevenue,
            m.discount,
            m.service,
            m.pbjtFnb,
            m.pbjtHiburan,
            m.pbjtHiburanKhusus,
            m.totalTax,
            m.totalRevenue,
          ]),
          [
            `TOTAL ${year}`,
            annualTotals.orderCount,
            annualTotals.grossRevenue,
            annualTotals.discount,
            annualTotals.service,
            annualTotals.pbjtFnb,
            annualTotals.pbjtHiburan,
            annualTotals.pbjtHiburanKhusus,
            annualTotals.totalTax,
            annualTotals.totalRevenue,
          ],
        ]
      );
      return c.body(csv, 200, {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="rekap-pajak-${year}.csv"`,
      });
    }

    return c.json({
      year,
      months,
      annualTotals,
    });
  });

  // =========================================================================
  // 7. GET /api/v1/orders, GET /api/v1/orders/:id, POST /api/v1/orders/:id/void
  // =========================================================================
  app.get('/api/v1/orders', async (c) => {
    await requirePerm(c, 'admin:reports');
    const status = c.req.query('status');
    const type = c.req.query('type');
    const search = (c.req.query('search') ?? '').trim().toLowerCase();
    const fromParam = c.req.query('from');
    const toParam = c.req.query('to');
    const cursorParam = c.req.query('cursor');
    const limit = Math.min(200, Math.max(1, Number(c.req.query('limit') ?? 50) || 50));

    const conditions = [];
    if (status && ['open', 'paid', 'void'].includes(status)) {
      conditions.push(eq(orders.status, status as 'open' | 'paid' | 'void'));
    }
    if (type && ['dine_in', 'takeaway', 'table_play'].includes(type)) {
      conditions.push(eq(orders.type, type as 'dine_in' | 'takeaway' | 'table_play'));
    }
    if (fromParam || toParam) {
      const range = parseDateRange(fromParam, toParam, getNow(), 30);
      conditions.push(gte(orders.createdAt, range.startDate));
      conditions.push(lt(orders.createdAt, range.endDate));
    }
    if (cursorParam) {
      const { date: cursorDate, id: cursorId } = parseKeysetCursor(cursorParam);
      if (cursorId) {
        conditions.push(
          or(
            lt(orders.createdAt, cursorDate),
            and(eq(orders.createdAt, cursorDate), lt(orders.id, cursorId))
          )!
        );
      } else {
        conditions.push(lt(orders.createdAt, cursorDate));
      }
    }
    if (search) {
      const likeNeedle = `%${escapeLikePattern(search)}%`;
      conditions.push(
        sql`(
          LOWER(${orders.id}::text) LIKE ${likeNeedle} ESCAPE '\\'
          OR LOWER(COALESCE(${orders.dineInTable}, '')) LIKE ${likeNeedle} ESCAPE '\\'
          OR EXISTS (
            SELECT 1 FROM ${orderItems} oi
            WHERE oi.order_id = ${orders.id}
              AND oi.status = 'active'
              AND LOWER(oi.name_snapshot) LIKE ${likeNeedle} ESCAPE '\\'
          )
          OR EXISTS (
            SELECT 1 FROM ${shifts} sh
            INNER JOIN ${users} u ON u.id = sh.user_id
            WHERE sh.id = ${orders.shiftId}
              AND LOWER(u.name) LIKE ${likeNeedle} ESCAPE '\\'
          )
        )`
      );
    }

    const [fetchedOrders, allUsers, allDevices] = await Promise.all([
      conditions.length > 0
        ? db
            .select()
            .from(orders)
            .where(and(...conditions))
            .orderBy(desc(orders.createdAt), desc(orders.id))
            .limit(limit + 1)
        : db
            .select()
            .from(orders)
            .orderBy(desc(orders.createdAt), desc(orders.id))
            .limit(limit + 1),
      db.select({ id: users.id, name: users.name }).from(users),
      db.select({ id: devices.id, name: devices.name }).from(devices),
    ]);

    const hasMore = fetchedOrders.length > limit;
    const rawOrders = fetchedOrders.slice(0, limit);
    const lastOrder = rawOrders[rawOrders.length - 1];
    const nextCursor =
      hasMore && lastOrder ? `${lastOrder.createdAt.toISOString()}|${lastOrder.id}` : null;

    const distinctShiftIds = Array.from(new Set(rawOrders.map((o) => o.shiftId)));
    const orderIds = rawOrders.map((o) => o.id);

    const [pageShifts, allItems, allPayments] = await Promise.all([
      distinctShiftIds.length > 0
        ? db
            .select({ id: shifts.id, userId: shifts.userId })
            .from(shifts)
            .where(inArray(shifts.id, distinctShiftIds))
        : Promise.resolve([]),
      orderIds.length > 0
        ? db.select().from(orderItems).where(inArray(orderItems.orderId, orderIds))
        : Promise.resolve([]),
      orderIds.length > 0
        ? db.select().from(payments).where(inArray(payments.orderId, orderIds))
        : Promise.resolve([]),
    ]);

    const shiftMap = new Map(pageShifts.map((s) => [s.id, s]));
    const userMap = new Map(allUsers.map((u) => [u.id, u]));
    const deviceMap = new Map(allDevices.map((d) => [d.id, d]));

    const itemsByOrder = new Map<string, Array<typeof orderItems.$inferSelect>>();
    for (const item of allItems) {
      const list = itemsByOrder.get(item.orderId) ?? [];
      list.push(item);
      itemsByOrder.set(item.orderId, list);
    }

    const paymentsByOrder = new Map<string, string[]>();
    for (const pm of allPayments) {
      const list = paymentsByOrder.get(pm.orderId) ?? [];
      if (!list.includes(pm.method)) list.push(pm.method);
      paymentsByOrder.set(pm.orderId, list);
    }

    const mapped = rawOrders.map((o) => {
      const sh = shiftMap.get(o.shiftId);
      const cashier = sh ? userMap.get(sh.userId) : undefined;
      const voidedByUser = o.voidedBy ? userMap.get(o.voidedBy) : undefined;
      const items = itemsByOrder.get(o.id) ?? [];
      const activeItems = items.filter((i) => i.status === 'active');

      return {
        id: o.id,
        orderCode: o.id.slice(0, 8).toUpperCase(),
        shiftId: o.shiftId,
        cashierName: cashier?.name ?? 'Kasir',
        deviceName: deviceMap.get(o.deviceId)?.name ?? 'Perangkat',
        type: o.type,
        dineInTable: o.dineInTable,
        status: o.status,
        subtotal: o.subtotal,
        discount: o.discount,
        discountReason: o.discountReason,
        service: o.service,
        tax: o.tax,
        total: o.total,
        voidReason: o.voidReason,
        voidedAt: o.voidedAt ? o.voidedAt.toISOString() : null,
        voidedByName: voidedByUser?.name ?? null,
        receiptToken: o.receiptToken,
        createdAt: o.createdAt.toISOString(),
        paidAt: o.paidAt ? o.paidAt.toISOString() : null,
        itemCount: activeItems.reduce((s, i) => s + i.qty, 0),
        itemNames: activeItems.map((i) => i.nameSnapshot),
        paymentMethods: paymentsByOrder.get(o.id) ?? [],
      };
    });

    return c.json({
      orders: mapped,
      nextCursor,
      hasMore,
    });
  });

  app.get('/api/v1/orders/:id', async (c) => {
    await requirePerm(c, 'admin:reports');
    const orderId = c.req.param('id');
    const [order] = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
    if (!order) {
      throw new ApiError('NOT_FOUND', 404, 'Pesanan tidak ditemukan');
    }

    const [items, sessions, orderPayments, allTables, [shift], allUsers, [device]] = await Promise.all([
      db.select().from(orderItems).where(eq(orderItems.orderId, orderId)),
      db.select().from(tableSessions).where(eq(tableSessions.orderId, orderId)),
      db.select().from(payments).where(eq(payments.orderId, orderId)),
      db.select().from(playTables),
      db.select().from(shifts).where(eq(shifts.id, order.shiftId)).limit(1),
      db.select().from(users),
      db.select().from(devices).where(eq(devices.id, order.deviceId)).limit(1),
    ]);

    const tableMap = new Map(allTables.map((t) => [t.id, t]));
    const userMap = new Map(allUsers.map((u) => [u.id, u]));

    return c.json({
      order: {
        id: order.id,
        orderCode: order.id.slice(0, 8).toUpperCase(),
        shiftId: order.shiftId,
        cashierName: shift ? userMap.get(shift.userId)?.name ?? 'Kasir' : 'Kasir',
        deviceName: device?.name ?? 'Perangkat',
        type: order.type,
        dineInTable: order.dineInTable,
        status: order.status,
        subtotal: order.subtotal,
        discount: order.discount,
        discountReason: order.discountReason,
        service: order.service,
        tax: order.tax,
        total: order.total,
        taxBreakdown: order.taxBreakdown,
        voidReason: order.voidReason,
        voidedAt: order.voidedAt ? order.voidedAt.toISOString() : null,
        voidedByName: order.voidedBy ? userMap.get(order.voidedBy)?.name ?? null : null,
        receiptToken: order.receiptToken,
        createdAt: order.createdAt.toISOString(),
        paidAt: order.paidAt ? order.paidAt.toISOString() : null,
        items: items.map((i) => ({
          id: i.id,
          menuItemId: i.menuItemId,
          name: i.nameSnapshot,
          taxCategory: i.taxCategory,
          qty: i.qty,
          unitPrice: i.unitPrice,
          unitCost: i.unitCost,
          status: i.status,
          voidReason: i.voidReason,
        })),
        sessions: sessions.map((s) => ({
          id: s.id,
          tableId: s.tableId,
          tableCode: tableMap.get(s.tableId)?.code ?? 'Meja',
          startedAt: s.startedAt.toISOString(),
          endedAt: s.endedAt ? s.endedAt.toISOString() : null,
          amount: s.amount,
          rateBreakdown: s.rateBreakdown,
        })),
        payments: orderPayments.map((pm) => ({
          id: pm.id,
          method: pm.method,
          amount: pm.amount,
          tendered: pm.tendered,
          reference: pm.reference,
          createdAt: pm.createdAt.toISOString(),
        })),
      },
    });
  });

  app.post('/api/v1/orders/:id/void', async (c) => {
    const actor = await requirePerm(c, 'pos:void_paid_order');
    const orderId = c.req.param('id');
    const rawBody = await c.req.json().catch(() => ({}));
    const parsed = voidOrderBodySchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new ApiError('REASON_REQUIRED', 400, 'Alasan void pesanan wajib diisi');
    }
    const reason = parsed.data.reason;

    const now = getNow();
    const { wasPaid, closedSessions } = await db.transaction(async (tx) => {
      const [order] = await tx
        .select()
        .from(orders)
        .where(eq(orders.id, orderId))
        .for('update')
        .limit(1);
      if (!order) {
        throw new ApiError('NOT_FOUND', 404, 'Pesanan tidak ditemukan');
      }
      if (order.status === 'void') {
        throw new ApiError('INVALID_TRANSITION', 422, 'Pesanan sudah dibatalkan');
      }

      const [updatedOrder] = await tx
        .update(orders)
        .set({
          status: 'void',
          voidReason: reason,
          voidedAt: now,
          voidedBy: actor.id,
          version: order.version + 1,
        })
        .where(and(eq(orders.id, orderId), ne(orders.status, 'void')))
        .returning({ id: orders.id });

      if (!updatedOrder) {
        throw new ApiError('INVALID_TRANSITION', 422, 'Pesanan sudah dibatalkan');
      }

      const paidFlag = order.status === 'paid';
      const openSessions = await tx
        .select()
        .from(tableSessions)
        .where(and(eq(tableSessions.orderId, orderId), isNull(tableSessions.endedAt)));

      for (const sess of openSessions) {
        await tx
          .update(tableSessions)
          .set({ endedAt: now, amount: 0 })
          .where(eq(tableSessions.id, sess.id));
      }

      if (paidFlag) {
        await recordStockMovementsForOrder(tx, orderId, actor.id, 'void_return', now);
      }

      await tx.insert(activityLogs).values({
        id: randomUUID(),
        userId: actor.id,
        approverUserId: actor.id,
        action: 'order.void',
        entity: 'order',
        entityId: orderId,
        payload: {
          reason,
          wasPaid: paidFlag,
          total: order.total,
          source: 'admin',
        },
        createdAt: now,
      });

      return { wasPaid: paidFlag, closedSessions: openSessions };
    });

    for (const sess of closedSessions) {
      realtimeBus.publish('table.updated', {
        action: 'voided',
        tableId: sess.tableId,
        sessionId: sess.id,
        orderId,
      });
    }

    realtimeBus.publish('order.updated', {
      action: 'void',
      orderId,
      status: 'void',
    });

    return c.json({
      order: {
        id: orderId,
        status: 'void',
        voidReason: reason,
        voidedAt: now.toISOString(),
        voidedBy: actor.id,
        stockRestored: wasPaid,
      },
    });
  });

  // =========================================================================
  // 8. GET /api/v1/activity-logs
  // =========================================================================
  app.get('/api/v1/activity-logs', async (c) => {
    await requirePerm(c, 'admin:activity_logs');
    const userId = c.req.query('userId');
    const action = c.req.query('action');
    const entity = c.req.query('entity');
    const fromParam = c.req.query('from');
    const toParam = c.req.query('to');
    const cursor = c.req.query('cursor');
    const limit = Math.min(200, Math.max(1, Number(c.req.query('limit') ?? 50) || 50));

    const conditions = [];
    if (userId) conditions.push(eq(activityLogs.userId, userId));
    if (entity) conditions.push(eq(activityLogs.entity, entity));
    if (fromParam || toParam) {
      const range = parseDateRange(fromParam, toParam, getNow(), 30);
      conditions.push(gte(activityLogs.createdAt, range.startDate));
      conditions.push(lt(activityLogs.createdAt, range.endDate));
    }
    if (action && action.trim()) {
      const prefix = `${escapeLikePattern(action.trim().toLowerCase())}%`;
      conditions.push(sql`LOWER(${activityLogs.action}) LIKE ${prefix} ESCAPE '\\'`);
    }
    if (cursor) {
      const { date: cursorDate, id: cursorId } = parseKeysetCursor(cursor);
      if (cursorId) {
        conditions.push(
          or(
            lt(activityLogs.createdAt, cursorDate),
            and(eq(activityLogs.createdAt, cursorDate), lt(activityLogs.id, cursorId))
          )!
        );
      } else {
        conditions.push(lt(activityLogs.createdAt, cursorDate));
      }
    }

    const [rawLogs, allUsers] = await Promise.all([
      conditions.length > 0
        ? db
            .select()
            .from(activityLogs)
            .where(and(...conditions))
            .orderBy(desc(activityLogs.createdAt), desc(activityLogs.id))
            .limit(limit + 1)
        : db
            .select()
            .from(activityLogs)
            .orderBy(desc(activityLogs.createdAt), desc(activityLogs.id))
            .limit(limit + 1),
      db.select({ id: users.id, name: users.name, role: users.role }).from(users),
    ]);

    const userMap = new Map(allUsers.map((u) => [u.id, u]));

    const hasMore = rawLogs.length > limit;
    const page = rawLogs.slice(0, limit);
    const lastLog = page[page.length - 1];
    const nextCursor =
      hasMore && lastLog ? `${lastLog.createdAt.toISOString()}|${lastLog.id}` : null;

    const logs = page.map((l) => {
      const actor = userMap.get(l.userId);
      const approver = l.approverUserId ? userMap.get(l.approverUserId) : undefined;
      return {
        id: l.id,
        userId: l.userId,
        userName: actor?.name ?? 'Sistem',
        userRole: actor?.role ?? null,
        approverUserId: l.approverUserId,
        approverName: approver?.name ?? null,
        action: l.action,
        entity: l.entity,
        entityId: l.entityId,
        payload: l.payload,
        createdAt: l.createdAt.toISOString(),
      };
    });

    if (c.req.query('format') === 'csv') {
      const csv = buildCsv(
        ['Waktu', 'Pengguna', 'Peran', 'Persetujuan', 'Aksi', 'Entitas', 'ID Entitas', 'Detail'],
        logs.map((l) => [
          l.createdAt,
          l.userName,
          l.userRole ?? '',
          l.approverName ?? '',
          l.action,
          l.entity,
          l.entityId,
          JSON.stringify(l.payload),
        ])
      );
      return c.body(csv, 200, {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': 'attachment; filename="log-aktivitas.csv"',
      });
    }

    return c.json({
      logs,
      nextCursor,
      hasMore,
    });
  });
}
