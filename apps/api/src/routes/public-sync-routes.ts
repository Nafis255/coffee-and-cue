import type { Hono } from 'hono';
import { z } from 'zod';
import { and, asc, eq, isNull } from 'drizzle-orm';
import {
  menuItems,
  orderItems,
  orders,
  payments,
  playTables,
  ratePlans,
  settings,
  shifts,
  tableSessions,
  users,
} from '@coffee-and-cue/db';
import { ApiError } from '../errors.js';
import { isValidReceiptToken } from '../crypto.js';
import {
  handleSyncPull,
  handleSyncPush,
  MVP_COMMAND_TYPES,
  type IncomingSyncCommand,
} from '../sync-engine.js';
import { APP_VERSION } from '../observability.js';
import type { JobQueueController } from '../jobs.js';
import type { RealtimeEventBus } from '../realtime.js';
import type { SecurityContext } from '../middleware/security.js';

const syncCommandSchema = z.object({
  mutationId: z.string().uuid(),
  seq: z.number().int().positive(),
  type: z.enum(MVP_COMMAND_TYPES),
  actorUserId: z.string().uuid(),
  actorProof: z.string().min(1),
  occurredAt: z.string().datetime(),
  skewAtCreationMs: z.number().int().optional(),
  retryOf: z.string().uuid().optional(),
  approverUserId: z.string().uuid().optional(),
  approverProof: z.string().min(1).optional(),
  payload: z.record(z.string(), z.unknown()),
});

const syncPushBodySchema = z.object({
  commands: z.array(syncCommandSchema).min(1).max(100),
  pendingCount: z.number().int().min(0).optional(),
});

export function registerPublicSyncRoutes(
  app: Hono,
  deps: {
    sec: SecurityContext;
    realtimeBus: RealtimeEventBus;
    jobQueue?: JobQueueController;
  }
): void {
  const { sec, realtimeBus, jobQueue } = deps;
  const {
    db,
    getNow,
    demoMode,
    requireDeviceAuth,
    requireDeviceOrAdminAuth,
    issueDeviceSessionCookie,
  } = sec;

  let healthCache: { checkedAtMs: number; database: 'ok' | 'degraded' } | null = null;
  const HEALTH_CACHE_TTL_MS = 3_000;

  app.get('/api/v1/health', async (c) => {
    const nowMs = Date.now();
    let database: 'ok' | 'degraded';
    if (healthCache && nowMs - healthCache.checkedAtMs < HEALTH_CACHE_TTL_MS) {
      database = healthCache.database;
    } else {
      database = 'ok';
      try {
        await db.select({ id: settings.key }).from(settings).limit(1);
      } catch {
        database = 'degraded';
      }
      healthCache = { checkedAtMs: nowMs, database };
    }

    const ok = database === 'ok';
    return c.json(
      {
        ok,
        service: 'coffee-and-cue-api',
        version: APP_VERSION,
        database,
        redis: jobQueue ? jobQueue.status() : process.env.REDIS_URL ? 'configured' : 'local_fallback',
        demoMode,
        serverTime: getNow().toISOString(),
      },
      ok ? 200 : 503
    );
  });

  app.post('/api/v1/sync/push', async (c) => {
    const device = await requireDeviceAuth(c.req.header('X-Device-Token'));
    issueDeviceSessionCookie(c, device.id);
    const rawDeviceTime = c.req.header('X-Device-Time');
    if (!rawDeviceTime) {
      throw new ApiError('VALIDATION_FAILED', 400, 'Header X-Device-Time wajib dikirim');
    }
    const deviceTime = new Date(rawDeviceTime);
    if (Number.isNaN(deviceTime.getTime())) {
      throw new ApiError('VALIDATION_FAILED', 400, 'Format X-Device-Time tidak valid');
    }

    const rawSyncBody = (await c.req.json()) as { commands?: unknown };
    if (Array.isArray(rawSyncBody?.commands) && rawSyncBody.commands.length > 100) {
      throw new ApiError(
        'VALIDATION_FAILED',
        400,
        'Maksimal 100 perintah per batch sinkronisasi'
      );
    }
    const parsed = syncPushBodySchema.parse(rawSyncBody);
    const out = await handleSyncPush(db, {
      device,
      deviceTime,
      commands: parsed.commands as IncomingSyncCommand[],
      pendingCount: parsed.pendingCount,
      now: getNow(),
    });
    const applied = out.results.filter((r) => r.status === 'applied').length;
    const rejected = out.results.filter((r) => r.status === 'rejected').length;
    if (applied > 0) {
      const hasTableCmd = parsed.commands.some(
        (cmd) =>
          cmd.type.startsWith('table.') ||
          cmd.type === 'order.merge' ||
          cmd.type === 'order.void'
      );
      const hasOrderCmd = parsed.commands.some((cmd) => cmd.type.startsWith('order.'));
      const hasStockCmd = parsed.commands.some(
        (cmd) => cmd.type === 'order.pay' || cmd.type === 'order.void'
      );
      if (hasTableCmd) realtimeBus.publish('table.updated', { deviceId: device.id, applied });
      if (hasOrderCmd) realtimeBus.publish('order.updated', { deviceId: device.id, applied });
      if (hasStockCmd && jobQueue) {
        void jobQueue.enqueue('stock.lowStockCheck', { deviceId: device.id });
      }
    }
    realtimeBus.publish('sync.status', { deviceId: device.id, applied, rejected });
    return c.json(out);
  });

  app.get('/api/v1/sync/pull', async (c) => {
    const device = await requireDeviceAuth(c.req.header('X-Device-Token'));
    issueDeviceSessionCookie(c, device.id);
    const rawCursor = c.req.query('cursor') ?? '0';
    const cursor = Number(rawCursor);
    if (!Number.isInteger(cursor) || cursor < 0) {
      throw new ApiError('VALIDATION_FAILED', 400, 'Parameter cursor harus bilangan bulat >= 0');
    }
    const out = await handleSyncPull(db, cursor, 500, device.id);
    return c.json(out);
  });

  app.get('/api/v1/public/catalog', async (c) => {
    c.header('Cache-Control', 'public, max-age=15, stale-while-revalidate=45');
    const [activeMenus, activeRates, activeTables, storeSettings] = await Promise.all([
      db
        .select({
          id: menuItems.id,
          category: menuItems.category,
          name: menuItems.name,
          price: menuItems.price,
          imageUrl: menuItems.imageUrl,
        })
        .from(menuItems)
        .where(and(eq(menuItems.active, true), isNull(menuItems.deletedAt)))
        .orderBy(asc(menuItems.createdAt), asc(menuItems.name)),
      db
        .select({
          id: ratePlans.id,
          name: ratePlans.name,
          tableType: ratePlans.tableType,
          dayType: ratePlans.dayType,
          startTime: ratePlans.startTime,
          endTime: ratePlans.endTime,
          pricePerHour: ratePlans.pricePerHour,
        })
        .from(ratePlans)
        .where(isNull(ratePlans.deletedAt))
        .orderBy(asc(ratePlans.tableType), asc(ratePlans.dayType), asc(ratePlans.startTime)),
      db
        .select({
          code: playTables.code,
          type: playTables.type,
        })
        .from(playTables)
        .where(and(eq(playTables.active, true), isNull(playTables.deletedAt)))
        .orderBy(asc(playTables.code)),
      db.select().from(settings),
    ]);

    const settingsMap = new Map(storeSettings.map((s) => [s.key, s.value]));
    const regularCount = activeTables.filter((t) => t.type === 'regular').length;
    const vipTables = activeTables.filter((t) => t.type === 'vip');

    return c.json({
      outlet: {
        name:
          (settingsMap.get('outlet_name') as string | undefined) ??
          (settingsMap.get('store_name') as string | undefined) ??
          'Coffee & Cue Makassar',
        address:
          (settingsMap.get('outlet_address') as string | undefined) ??
          (settingsMap.get('store_address') as string | undefined) ??
          'Jl. Penghibur No. 48, Losari, Makassar',
        phone: (settingsMap.get('outlet_phone') as string | undefined) ?? null,
        openTime: (settingsMap.get('open_time') as string | undefined) ?? '10:00',
        closeTime: (settingsMap.get('close_time') as string | undefined) ?? '02:00',
        sessionMinimumMinutes: Number(settingsMap.get('session_minimum_minutes') ?? 60) || 60,
        sessionRoundUpMinutes: Number(settingsMap.get('session_round_up_minutes') ?? 15) || 15,
        serviceBps: Number(settingsMap.get('service_bps') ?? 500),
        taxBpsFnb: Number(settingsMap.get('tax_bps_fnb') ?? 1000),
        taxBpsHiburan: Number(settingsMap.get('tax_bps_hiburan') ?? 1000),
      },
      menuItems: activeMenus,
      ratePlans: activeRates,
      tables: {
        totalCount: activeTables.length,
        regularCount,
        vipCount: vipTables.length,
        vipCodes: vipTables.map((t) => t.code),
      },
    });
  });

  app.get('/api/v1/public/receipts/:token', async (c) => {
    c.header('Cache-Control', 'no-store, private');
    const token = c.req.param('token');
    if (!isValidReceiptToken(token)) {
      throw new ApiError('NOT_FOUND', 404, 'Struk tidak ditemukan');
    }
    const [order] = await db
      .select()
      .from(orders)
      .where(and(eq(orders.receiptToken, token), eq(orders.status, 'paid')))
      .limit(1);
    if (!order) {
      throw new ApiError('NOT_FOUND', 404, 'Struk tidak ditemukan');
    }

    const [items, sessions, orderPayments, storeSettings, allTables, orderShiftRows] =
      await Promise.all([
        db
          .select()
          .from(orderItems)
          .where(and(eq(orderItems.orderId, order.id), eq(orderItems.status, 'active'))),
        db.select().from(tableSessions).where(eq(tableSessions.orderId, order.id)),
        db.select().from(payments).where(eq(payments.orderId, order.id)),
        db.select().from(settings),
        db.select({ id: playTables.id, code: playTables.code }).from(playTables),
        order.shiftId
          ? db
              .select({ userId: shifts.userId })
              .from(shifts)
              .where(eq(shifts.id, order.shiftId))
              .limit(1)
          : Promise.resolve([]),
      ]);

    const settingsMap = new Map(storeSettings.map((s) => [s.key, s.value]));
    const tableCodeById = new Map(allTables.map((t) => [t.id, t.code]));
    let cashierName: string | null = null;
    const shiftUserId = orderShiftRows[0]?.userId;
    if (shiftUserId) {
      const [cashierRow] = await db
        .select({ name: users.name })
        .from(users)
        .where(eq(users.id, shiftUserId))
        .limit(1);
      cashierName = cashierRow?.name ?? null;
    }

    return c.json({
      store: {
        name:
          (settingsMap.get('outlet_name') as string | undefined) ??
          (settingsMap.get('store_name') as string | undefined) ??
          'Coffee & Cue Makassar',
        address:
          (settingsMap.get('outlet_address') as string | undefined) ??
          (settingsMap.get('store_address') as string | undefined) ??
          'Jl. Penghibur No. 48, Losari, Makassar',
        phone: (settingsMap.get('outlet_phone') as string | undefined) ?? null,
        receiptWidthMm: Number(settingsMap.get('receipt_width_mm')) === 58 ? 58 : 80,
      },
      receipt: {
        orderId: order.id,
        receiptToken: order.receiptToken,
        type: order.type,
        dineInTable: order.dineInTable,
        cashierName,
        status: order.status,
        subtotal: order.subtotal,
        discount: order.discount,
        discountReason: order.discountReason,
        service: order.service,
        tax: order.tax,
        total: order.total,
        taxBreakdown: order.taxBreakdown,
        createdAt: order.createdAt.toISOString(),
        paidAt: order.paidAt ? order.paidAt.toISOString() : null,
        items: items.map((it) => ({
          id: it.id,
          name: it.nameSnapshot,
          qty: it.qty,
          unitPrice: it.unitPrice,
          lineTotal: it.qty * it.unitPrice,
        })),
        sessions: sessions.map((s) => ({
          id: s.id,
          tableId: s.tableId,
          tableCode: tableCodeById.get(s.tableId) ?? null,
          startedAt: s.startedAt.toISOString(),
          endedAt: s.endedAt ? s.endedAt.toISOString() : null,
          amount: s.amount,
          rateBreakdown: s.rateBreakdown,
        })),
        payments: orderPayments.map((pm) => ({
          method: pm.method,
          amount: pm.amount,
          tendered: pm.tendered,
        })),
      },
    });
  });

  app.get('/api/v1/tables', async (c) => {
    await requireDeviceOrAdminAuth(c);
    const [tables, activeSessions] = await Promise.all([
      db.select().from(playTables).where(and(eq(playTables.active, true), isNull(playTables.deletedAt))),
      db.select().from(tableSessions).where(isNull(tableSessions.endedAt)),
    ]);

    const activeByTable = new Map(activeSessions.map((s) => [s.tableId, s]));
    return c.json({
      serverTime: getNow().toISOString(),
      tables: tables.map((t) => {
        const active = activeByTable.get(t.id);
        return {
          id: t.id,
          code: t.code,
          type: t.type,
          status: active ? 'occupied' : 'available',
          activeSession: active
            ? {
                id: active.id,
                orderId: active.orderId,
                startedAt: active.startedAt.toISOString(),
              }
            : null,
        };
      }),
    });
  });
}
