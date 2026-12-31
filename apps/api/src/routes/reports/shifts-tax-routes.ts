import type { Hono } from 'hono';
import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, lt, lte, ne } from 'drizzle-orm';
import {
  devices,
  orders,
  payments,
  shiftCashMovements,
  shifts,
  users,
} from '@coffee-and-cue/db';
import type { TaxCategory } from '@coffee-and-cue/shared';
import { ApiError } from '../../errors.js';
import {
  buildCsv,
  fetchInChunks,
  getOperationalDayKey,
  loadOperationalDayOptions,
  MONTH_LABELS_ID,
  operationalDayStart,
  pad2,
  parseDateRange,
  parseTaxBreakdown,
  type ReportsRouteContext,
} from './helpers.js';

export function registerReportsShiftsTaxRoutes(app: Hono, ctx: ReportsRouteContext): void {
  const { db, getNow, requirePerm } = ctx;

  // =========================================================================
  // 5. GET /api/v1/reports/shifts & GET /api/v1/reports/shifts/:id
  // =========================================================================
  app.get('/api/v1/reports/shifts', async (c) => {
    await requirePerm(c, 'admin:reports');
    const fromParam = c.req.query('from');
    const toParam = c.req.query('to');
    const limit = Math.min(200, Math.max(1, Number(c.req.query('limit') ?? 50) || 50));

    const conditions = [];
    if (fromParam || toParam) {
      const opDay = await loadOperationalDayOptions(db);
      const range = parseDateRange(fromParam, toParam, getNow(), 30, opDay);
      conditions.push(gte(shifts.openedAt, range.startDate));
      conditions.push(lt(shifts.openedAt, range.endDate));
    }

    const [shiftRows, allUsers, allDevices] = await Promise.all([
      conditions.length > 0
        ? db
            .select()
            .from(shifts)
            .where(and(...conditions))
            .orderBy(desc(shifts.openedAt))
            .limit(limit)
        : db.select().from(shifts).orderBy(desc(shifts.openedAt)).limit(limit),
      db.select({ id: users.id, name: users.name }).from(users),
      db.select({ id: devices.id, name: devices.name }).from(devices),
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

    // An order paid in this shift counts in cashSales if it is currently 'paid', OR if it was
    // voided strictly AFTER this shift closed (so closed historical shifts are never corrupted).
    // Orders paid AND voided within the same shift have net cash impact = 0 (excluded from cashSales).
    const settledInShift = (o: {
      status: string;
      paidAt: Date | null;
      voidedAt: Date | null;
    }): boolean => {
      if (o.status === 'paid') return true;
      if (
        o.status === 'void' &&
        o.paidAt !== null &&
        shift.closedAt !== null &&
        o.voidedAt !== null &&
        o.voidedAt.getTime() > shift.closedAt.getTime()
      ) {
        return true;
      }
      return false;
    };

    const paidOrderIds = new Set(shiftOrders.filter(settledInShift).map((o) => o.id));
    const externalOrderIds = Array.from(
      new Set(
        shiftPayments
          .map((pm) => pm.orderId)
          .filter((oid) => !shiftOrders.some((o) => o.id === oid))
      )
    );
    if (externalOrderIds.length > 0) {
      const extOrders = await db
        .select({
          id: orders.id,
          status: orders.status,
          paidAt: orders.paidAt,
          voidedAt: orders.voidedAt,
        })
        .from(orders)
        .where(inArray(orders.id, externalOrderIds));
      for (const eo of extOrders) {
        if (settledInShift(eo)) paidOrderIds.add(eo.id);
      }
    }

    // Cross-shift cash refunds: paid orders from an EARLIER shift voided on this same device
    // during this shift's active window reduce cash expected in this shift's drawer.
    const crossShiftVoidConds = [
      eq(orders.status, 'void'),
      eq(orders.deviceId, shift.deviceId),
      isNotNull(orders.paidAt),
      isNotNull(orders.voidedAt),
      gte(orders.voidedAt, shift.openedAt),
    ];
    if (shift.closedAt) {
      crossShiftVoidConds.push(lte(orders.voidedAt, shift.closedAt));
    }
    const voidedDuringShiftOrders = await db
      .select({ id: orders.id })
      .from(orders)
      .where(and(...crossShiftVoidConds));
    let cashVoidRefunds = 0;
    if (voidedDuringShiftOrders.length > 0) {
      const crossVoidOrderIds = voidedDuringShiftOrders.map((o) => o.id);
      const crossCashPayments = await db
        .select({ amount: payments.amount, shiftId: payments.shiftId })
        .from(payments)
        .where(
          and(
            inArray(payments.orderId, crossVoidOrderIds),
            eq(payments.method, 'cash'),
            ne(payments.shiftId, shiftId)
          )
        );
      for (const pm of crossCashPayments) {
        cashVoidRefunds += pm.amount;
      }
    }

    const voidCount = shiftOrders.filter(
      (o) =>
        o.status === 'void' &&
        !(typeof o.voidReason === 'string' && o.voidReason.startsWith('Digabung ke pesanan'))
    ).length;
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

    const expectedCash =
      shift.openingCash + cashSales - cashVoidRefunds + cashInTotal - cashOutTotal;
    const actualCash = shift.closingCash;
    const cashVariance = actualCash !== null ? actualCash - expectedCash : null;
    const paymentsByMethod = Array.from(methodMap.values()).sort((a, b) => b.amount - a.amount);

    if (c.req.query('format') === 'csv') {
      const csv = buildCsv(
        ['Metode Pembayaran', 'Jumlah Transaksi', 'Total (Rp)'],
        [
          ...paymentsByMethod.map((m) => [m.method, m.count, m.amount]),
          ['Kas Awal', '', shift.openingCash],
          ['Pengembalian Batal Lintas Shift', '', -cashVoidRefunds],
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
      cashVoidRefunds,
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
    const opDay = await loadOperationalDayOptions(db);
    const defaultYear = Number(getOperationalDayKey(getNow(), opDay).slice(0, 4));
    const yearParam = c.req.query('year');
    const year = yearParam ? Number(yearParam) : defaultYear;
    if (!Number.isInteger(year) || year < 2020 || year > 2100) {
      throw new ApiError('VALIDATION_FAILED', 400, 'Parameter year tidak valid');
    }

    const startDate = operationalDayStart(`${year}-01-01`, opDay);
    const endDate = operationalDayStart(`${year + 1}-01-01`, opDay);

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
      const opDayKey = getOperationalDayKey(o.createdAt, opDay);
      const monthIdx = Number(opDayKey.slice(5, 7)) - 1;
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
}
