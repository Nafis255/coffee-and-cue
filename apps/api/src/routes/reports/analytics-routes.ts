import type { Hono } from 'hono';
import { and, eq, gte, inArray, isNull, lt, sql } from 'drizzle-orm';
import {
  ingredients,
  menuItems,
  orderItems,
  orders,
  payments,
  playTables,
  stockMovements,
  tableSessions,
} from '@coffee-and-cue/db';
import { ApiError } from '../../errors.js';
import {
  addDaysToKey,
  buildCsv,
  DAY_MS,
  fetchInChunks,
  getIsoWeekKey,
  getOperatingHoursPerDay,
  getOperationalDayKey,
  getWitaParts,
  loadOperationalDayOptions,
  operationalDayStart,
  parseDateRange,
  pctDelta,
  type ReportsRouteContext,
} from './helpers.js';

export function registerReportsAnalyticsRoutes(app: Hono, ctx: ReportsRouteContext): void {
  const { db, getNow, requirePerm } = ctx;

  // =========================================================================
  // 1. GET /api/v1/reports/summary
  // =========================================================================
  app.get('/api/v1/reports/summary', async (c) => {
    await requirePerm(c, 'admin:reports');
    const opDay = await loadOperationalDayOptions(db);
    const range = parseDateRange(c.req.query('from'), c.req.query('to'), getNow(), 1, opDay);
    // PRD RPT-01: Single operational day compares against same day last week (H-7);
    // multi-day range compares against immediately preceding window of equal length.
    const prevFrom =
      range.spanDays === 1
        ? addDaysToKey(range.from, -7)
        : addDaysToKey(range.from, -range.spanDays);
    const prevTo =
      range.spanDays === 1 ? prevFrom : addDaysToKey(range.from, -1);
    const prevStart = operationalDayStart(prevFrom, opDay);
    const prevEnd = operationalDayStart(addDaysToKey(prevTo, 1), opDay);

    const aggregateWindow = async (start: Date, end: Date) => {
      const [orderStatusAgg, itemAgg, sessionAgg, paymentAgg, realVoidAgg] = await Promise.all([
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
        db
          .select({
            orderCount: sql<number>`COUNT(*)::int`,
            revenue: sql<string | number>`COALESCE(SUM(${orders.total}), 0)::bigint`,
          })
          .from(orders)
          .where(
            and(
              eq(orders.status, 'void'),
              gte(orders.createdAt, start),
              lt(orders.createdAt, end),
              sql`COALESCE(${orders.voidReason}, '') NOT LIKE 'Digabung ke pesanan%'`
            )
          ),
      ]);

      const paidRow = orderStatusAgg.find((r) => r.status === 'paid');
      const voidRow = realVoidAgg[0];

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
    const opDay = await loadOperationalDayOptions(db);
    const range = parseDateRange(c.req.query('from'), c.req.query('to'), getNow(), 7, opDay);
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
      const opDayKey = getOperationalDayKey(o.createdAt, opDay);
      const { dayOfWeek, hour } = getWitaParts(o.createdAt, opDay.utcOffsetMinutes);
      const hmKey = `${dayOfWeek}-${hour}`;
      const hmCell = orderHeatmapMap.get(hmKey) ?? { dayOfWeek, hour, orderCount: 0, revenue: 0 };
      hmCell.orderCount += 1;
      hmCell.revenue += o.total;
      orderHeatmapMap.set(hmKey, hmCell);

      const bucketKey =
        granularity === 'day'
          ? opDayKey
          : granularity === 'week'
            ? getIsoWeekKey(opDayKey)
            : opDayKey.slice(0, 7);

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
    const opDay = await loadOperationalDayOptions(db);
    const range = parseDateRange(c.req.query('from'), c.req.query('to'), getNow(), 7, opDay);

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
    const opDay = await loadOperationalDayOptions(db);
    const range = parseDateRange(c.req.query('from'), c.req.query('to'), getNow(), 7, opDay);
    const now = getNow();

    const [tables, allSessions, operatingHoursPerDay] = await Promise.all([
      db.select().from(playTables),
      db
        .select({
          session: tableSessions,
          orderStatus: orders.status,
          orderCreatedAt: orders.createdAt,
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
        deleted: boolean;
        sessionCount: number;
        totalMinutes: number;
        revenue: number;
      }
    >();
    for (const t of tables) {
      perTable.set(t.id, {
        tableId: t.id,
        code: t.deletedAt ? `${t.code} (Arsip)` : t.code,
        type: t.type,
        deleted: Boolean(t.deletedAt),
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
        // M-04 & Boundary parity: Only count realized revenue from settled ('paid') orders
        // created within [range.startDate, range.endDate) so cross-06:00 sessions are never double-counted.
        if (
          row.orderStatus === 'paid' &&
          row.orderCreatedAt >= range.startDate &&
          row.orderCreatedAt < range.endDate
        ) {
          agg.revenue += s.amount;
        }
      }

      // Distribute occupied minutes across hourly heatmap buckets (WITA)
      let cursorMs = clampedStart.getTime();
      const endMs = clampedEnd.getTime();
      while (cursorMs < endMs) {
        const nextHourMs = Math.min(endMs, Math.floor(cursorMs / 3600000) * 3600000 + 3600000);
        const { dayOfWeek, hour } = getWitaParts(new Date(cursorMs), opDay.utcOffsetMinutes);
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
      .filter((t) => !t.deleted || t.sessionCount > 0 || t.revenue > 0)
      .map(({ deleted: _deleted, ...t }) => ({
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
}
