import { randomUUID } from 'node:crypto';
import type { Hono } from 'hono';
import { and, asc, desc, eq, gte, inArray, isNull, lt, ne, or, sql } from 'drizzle-orm';
import {
  activityLogs,
  devices,
  orderItems,
  orders,
  payments,
  playTables,
  shifts,
  tableSessions,
  users,
} from '@coffee-and-cue/db';
import { formatOrderCode } from '@coffee-and-cue/shared';
import { ApiError } from '../../errors.js';
import { recordStockMovementsForOrder } from '../../sync-engine.js';
import {
  addDaysToKey,
  buildCsv,
  escapeLikePattern,
  fetchInChunks,
  loadOperationalDayOptions,
  operationalDayStart,
  parseDateRange,
  parseKeysetCursor,
  voidOrderBodySchema,
  type ReportsRouteContext,
} from './helpers.js';

export function registerReportsOrdersAuditRoutes(app: Hono, ctx: ReportsRouteContext): void {
  const { db, realtimeBus, getNow, requirePerm } = ctx;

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
      const opDay = await loadOperationalDayOptions(db);
      const range = parseDateRange(fromParam, toParam, getNow(), 30, opDay);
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
      const cleanedSearch = search.replace(/^#+/, '').trim();
      if (cleanedSearch) {
        const likeNeedle = `%${escapeLikePattern(cleanedSearch)}%`;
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
              SELECT 1 FROM ${tableSessions} ts
              INNER JOIN ${playTables} pt ON pt.id = ts.table_id
              WHERE ts.order_id = ${orders.id}
                AND LOWER(pt.code) LIKE ${likeNeedle} ESCAPE '\\'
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
        orderCode: formatOrderCode(o.id),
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
      db.select({ id: users.id, name: users.name, role: users.role }).from(users),
      db.select().from(devices).where(eq(devices.id, order.deviceId)).limit(1),
    ]);

    const tableMap = new Map(allTables.map((t) => [t.id, t]));
    const userMap = new Map(allUsers.map((u) => [u.id, u]));

    return c.json({
      order: {
        id: order.id,
        orderCode: formatOrderCode(order.id),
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
    const isCsv = c.req.query('format') === 'csv';
    const rawLimit = c.req.query('limit');
    const maxLimit = isCsv ? 2000 : 200;
    const defaultLimit = isCsv ? 2000 : 50;
    const limit = Math.min(maxLimit, Math.max(1, Number(rawLimit ?? defaultLimit) || defaultLimit));

    const conditions = [];
    if (userId) conditions.push(eq(activityLogs.userId, userId));
    if (entity) conditions.push(eq(activityLogs.entity, entity));
    if (fromParam || toParam) {
      const opDay = await loadOperationalDayOptions(db);
      const range = parseDateRange(fromParam, toParam, getNow(), 30, opDay);
      conditions.push(gte(activityLogs.createdAt, range.startDate));
      conditions.push(lt(activityLogs.createdAt, range.endDate));
    }
    if (action && action.trim()) {
      const normalizedAction = action.trim().toLowerCase();
      if (normalizedAction === 'group:void_discount') {
        conditions.push(
          or(
            sql`LOWER(${activityLogs.action}) LIKE 'order.void%'`,
            sql`LOWER(${activityLogs.action}) LIKE 'order.item_void%'`,
            sql`LOWER(${activityLogs.action}) LIKE 'discount%'`,
            sql`LOWER(${activityLogs.action}) LIKE 'order.discount%'`,
            sql`LOWER(${activityLogs.action}) LIKE 'receipt.reprint%'`
          )!
        );
      } else if (normalizedAction === 'group:shift') {
        conditions.push(sql`LOWER(${activityLogs.action}) LIKE 'shift.%'`);
      } else if (normalizedAction === 'group:menu_stock') {
        conditions.push(
          or(
            sql`LOWER(${activityLogs.action}) LIKE 'menu.%'`,
            sql`LOWER(${activityLogs.action}) LIKE 'recipe.%'`,
            sql`LOWER(${activityLogs.action}) LIKE 'stock.%'`,
            sql`LOWER(${activityLogs.action}) LIKE 'ingredient.%'`
          )!
        );
      } else if (normalizedAction === 'group:table_rate') {
        conditions.push(
          or(
            sql`LOWER(${activityLogs.action}) LIKE 'table.%'`,
            sql`LOWER(${activityLogs.action}) LIKE 'rate_plan.%'`
          )!
        );
      } else if (normalizedAction === 'group:staff_settings') {
        conditions.push(
          or(
            sql`LOWER(${activityLogs.action}) LIKE 'user.%'`,
            sql`LOWER(${activityLogs.action}) LIKE 'settings.%'`,
            sql`LOWER(${activityLogs.action}) LIKE 'device.%'`,
            sql`LOWER(${activityLogs.action}) LIKE 'auth.%'`,
            sql`LOWER(${activityLogs.action}) LIKE 'sync.%'`
          )!
        );
      } else if (normalizedAction === 'discount') {
        conditions.push(
          or(
            sql`LOWER(${activityLogs.action}) LIKE 'discount%'`,
            sql`LOWER(${activityLogs.action}) LIKE 'order.discount%'`
          )!
        );
      } else if (normalizedAction === 'menu.') {
        conditions.push(
          or(
            sql`LOWER(${activityLogs.action}) LIKE 'menu.%'`,
            sql`LOWER(${activityLogs.action}) LIKE 'recipe.%'`
          )!
        );
      } else if (normalizedAction === 'stock.') {
        conditions.push(
          or(
            sql`LOWER(${activityLogs.action}) LIKE 'stock.%'`,
            sql`LOWER(${activityLogs.action}) LIKE 'ingredient.%'`
          )!
        );
      } else {
        const prefix = `${escapeLikePattern(normalizedAction)}%`;
        conditions.push(sql`LOWER(${activityLogs.action}) LIKE ${prefix} ESCAPE '\\'`);
      }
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
      const formatPayloadSummary = (payload: unknown): string => {
        if (!payload || typeof payload !== 'object') return '-';
        const parts: string[] = [];
        for (const [k, v] of Object.entries(payload as Record<string, unknown>)) {
          if (v === null || v === undefined || v === '') continue;
          if (/id$/i.test(k) && typeof v === 'string' && v.length === 36) continue;
          if (typeof v === 'string' && v.startsWith('data:image/')) {
            parts.push(`${k}: [gambar terunggah]`);
            continue;
          }
          if (k.toLowerCase().endsWith('_bps') && typeof v === 'number') {
            parts.push(`${k}: ${(v / 100).toFixed(1)}%`);
            continue;
          }
          parts.push(`${k}: ${typeof v === 'object' ? JSON.stringify(v) : String(v)}`);
        }
        return parts.join('; ') || '-';
      };
      const csv = buildCsv(
        ['Waktu', 'Pengguna', 'Peran', 'Persetujuan', 'Aksi', 'Entitas', 'Ringkasan'],
        logs.map((l) => [
          l.createdAt,
          l.userName,
          l.userRole ?? '',
          l.approverName ?? '',
          l.action,
          l.entity,
          formatPayloadSummary(l.payload),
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
