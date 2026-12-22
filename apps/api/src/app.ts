import { randomBytes, randomUUID } from 'node:crypto';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { z } from 'zod';
import { and, eq, isNull } from 'drizzle-orm';
import {
  devices,
  orderItems,
  orders,
  payments,
  playTables,
  settings,
  tableSessions,
  users,
} from '@coffee-and-cue/db';
import { can } from '@coffee-and-cue/shared';
import { ApiError, formatErrorBody } from './errors.js';
import { hashToken, signSessionToken, verifySessionToken } from './crypto.js';
import {
  handleSyncPull,
  handleSyncPush,
  MVP_COMMAND_TYPES,
  type AppDb,
  type IncomingSyncCommand,
} from './sync-engine.js';
import { registerAdminStockRoutes } from './routes/admin-stock.js';
import { registerTablesRatesRoutes } from './routes/tables-rates.js';
import { registerReportsRoutes } from './routes/reports.js';
import { RealtimeEventBus } from './realtime.js';
import { APP_VERSION, logger, reportError } from './observability.js';
import type { JobQueueController } from './jobs.js';

export interface CreateAppOptions {
  db: AppDb;
  sessionSecret?: string;
  now?: () => Date;
  realtimeBus?: RealtimeEventBus;
  jobQueue?: JobQueueController;
  demoMode?: boolean;
}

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
  payload: z.record(z.unknown()),
});

const syncPushBodySchema = z.object({
  commands: z.array(syncCommandSchema).min(1).max(100),
});

const registerDeviceSchema = z.object({
  name: z.string().trim().min(2).max(80),
});

const demoAuthSchema = z.object({
  role: z.enum(['owner', 'manager', 'cashier']),
});

const pinAuthSchema = z.object({
  userId: z.string().uuid(),
  pin: z.string().min(4).max(8),
});

export function createApp(options: CreateAppOptions) {
  const db = options.db;
  const sessionSecret = options.sessionSecret ?? process.env.SESSION_SECRET ?? 'dev-coffee-cue-secret';
  const getNow = options.now ?? (() => new Date());
  const realtimeBus = options.realtimeBus ?? new RealtimeEventBus();
  const jobQueue = options.jobQueue;
  const demoMode = options.demoMode ?? process.env.DEMO_MODE !== 'false';

  const app = new Hono();

  app.use('*', cors());

  app.use('*', async (c, next) => {
    const requestId = c.req.header('X-Request-Id') ?? randomUUID();
    const started = Date.now();
    await next();
    c.header('X-Request-Id', requestId);
    logger.info(
      {
        requestId,
        method: c.req.method,
        path: c.req.path,
        status: c.res.status,
        durationMs: Date.now() - started,
        hasDeviceToken: Boolean(c.req.header('X-Device-Token')),
      },
      'http_request'
    );
  });

  app.onError((err, c) => {
    const requestId = c.req.header('X-Request-Id') ?? randomUUID();
    c.header('X-Request-Id', requestId);
    if (err instanceof ApiError) {
      return c.json(formatErrorBody(err, requestId), err.httpStatus as 400);
    }
    if (err instanceof z.ZodError) {
      const apiErr = new ApiError('VALIDATION_FAILED', 400, 'Payload permintaan tidak valid', {
        issues: err.issues,
      });
      return c.json(formatErrorBody(apiErr, requestId), 400);
    }
    reportError(err, {
      requestId,
      method: c.req.method,
      path: c.req.path,
    });
    const internalErr = new ApiError('INTERNAL', 500, 'Terjadi kesalahan internal server');
    return c.json(formatErrorBody(internalErr, requestId), 500);
  });

  async function requireAdminAuth(authHeader: string | undefined) {
    if (!authHeader?.startsWith('Bearer ')) {
      throw new ApiError('UNAUTHENTICATED', 401, 'Token autentikasi diperlukan');
    }
    const token = authHeader.slice('Bearer '.length).trim();
    const session = verifySessionToken(sessionSecret, token, getNow().getTime());
    if (!session) {
      throw new ApiError('UNAUTHENTICATED', 401, 'Sesi tidak valid atau kedaluwarsa');
    }
    const [user] = await db.select().from(users).where(eq(users.id, session.userId)).limit(1);
    if (!user || !user.active) {
      throw new ApiError('USER_INACTIVE', 403, 'Pengguna tidak aktif');
    }
    return user;
  }

  async function requireDeviceAuth(deviceToken: string | undefined) {
    if (!deviceToken) {
      throw new ApiError('UNAUTHENTICATED', 401, 'Header X-Device-Token wajib dikirim');
    }
    const tokenHash = hashToken(deviceToken);
    const [device] = await db
      .select()
      .from(devices)
      .where(eq(devices.tokenHash, tokenHash))
      .limit(1);
    if (!device) {
      throw new ApiError('UNAUTHENTICATED', 401, 'Perangkat tidak dikenali');
    }
    if (device.revokedAt) {
      throw new ApiError('DEVICE_REVOKED', 401, 'Akses perangkat ini telah dicabut');
    }
    return device;
  }

  app.get('/api/v1/health', async (c) => {
    let database: 'ok' | 'degraded' = 'ok';
    try {
      await db.select({ id: settings.key }).from(settings).limit(1);
    } catch {
      database = 'degraded';
    }
    return c.json({
      ok: database === 'ok',
      service: 'coffee-and-cue-api',
      version: APP_VERSION,
      database,
      redis: jobQueue ? jobQueue.status() : process.env.REDIS_URL ? 'configured' : 'local_fallback',
      demoMode,
      serverTime: getNow().toISOString(),
    });
  });

  app.post('/api/v1/auth/demo', async (c) => {
    if (!demoMode) {
      throw new ApiError('FORBIDDEN', 403, 'Login akun demo dinonaktifkan di lingkungan produksi');
    }
    const body = demoAuthSchema.parse(await c.req.json());
    const [user] = await db
      .select()
      .from(users)
      .where(and(eq(users.role, body.role), eq(users.active, true)))
      .limit(1);
    if (!user) {
      throw new ApiError('NOT_FOUND', 404, `Pengguna demo untuk peran ${body.role} tidak ditemukan`);
    }
    const exp = getNow().getTime() + 24 * 60 * 60 * 1000;
    const token = signSessionToken(sessionSecret, {
      userId: user.id,
      role: user.role,
      exp,
    });
    return c.json({
      token,
      expiresAt: new Date(exp).toISOString(),
      user: {
        id: user.id,
        name: user.name,
        role: user.role,
        email: user.email,
      },
    });
  });

  app.post('/api/v1/auth/pin', async (c) => {
    const body = pinAuthSchema.parse(await c.req.json());
    const [user] = await db.select().from(users).where(eq(users.id, body.userId)).limit(1);
    if (!user) {
      throw new ApiError('UNAUTHENTICATED', 401, 'Pengguna atau PIN tidak valid');
    }
    if (!user.active) {
      throw new ApiError('USER_INACTIVE', 403, 'Akun pengguna tidak aktif');
    }
    const hashedPin = hashToken(`${user.pinProofSalt ?? ''}:${body.pin}`);
    if (user.pinVerifier && user.pinVerifier !== hashedPin && user.pinVerifier !== body.pin) {
      throw new ApiError('UNAUTHENTICATED', 401, 'PIN tidak valid');
    }
    const exp = getNow().getTime() + 12 * 60 * 60 * 1000;
    const token = signSessionToken(sessionSecret, {
      userId: user.id,
      role: user.role,
      exp,
    });
    return c.json({
      token,
      user: {
        id: user.id,
        name: user.name,
        role: user.role,
        pinProofKey: user.pinProofKey,
      },
    });
  });

  app.post('/api/v1/auth/devices', async (c) => {
    const actor = await requireAdminAuth(c.req.header('Authorization'));
    if (!can(actor.role, 'admin:devices')) {
      throw new ApiError('FORBIDDEN', 403, 'Tidak memiliki izin mendaftarkan perangkat');
    }
    const body = registerDeviceSchema.parse(await c.req.json());
    const deviceId = randomUUID();
    const rawToken = `cc_dev_${randomBytes(24).toString('hex')}`;
    const tokenHash = hashToken(rawToken);

    await db.insert(devices).values({
      id: deviceId,
      name: body.name,
      tokenHash,
      lastSeq: 0,
      createdBy: actor.id,
    });

    return c.json(
      {
        device: {
          id: deviceId,
          name: body.name,
          lastSeq: 0,
        },
        deviceToken: rawToken,
      },
      201
    );
  });

  app.delete('/api/v1/auth/devices/:id', async (c) => {
    const actor = await requireAdminAuth(c.req.header('Authorization'));
    if (!can(actor.role, 'admin:devices')) {
      throw new ApiError('FORBIDDEN', 403, 'Tidak memiliki izin mencabut perangkat');
    }
    const deviceId = c.req.param('id');
    const [existing] = await db.select().from(devices).where(eq(devices.id, deviceId)).limit(1);
    if (!existing) {
      throw new ApiError('NOT_FOUND', 404, 'Perangkat tidak ditemukan');
    }
    const revokedAt = getNow();
    await db.update(devices).set({ revokedAt }).where(eq(devices.id, deviceId));
    return c.json({ id: deviceId, revokedAt: revokedAt.toISOString() });
  });

  app.post('/api/v1/sync/push', async (c) => {
    const device = await requireDeviceAuth(c.req.header('X-Device-Token'));
    const rawDeviceTime = c.req.header('X-Device-Time');
    if (!rawDeviceTime) {
      throw new ApiError('VALIDATION_FAILED', 400, 'Header X-Device-Time wajib dikirim');
    }
    const deviceTime = new Date(rawDeviceTime);
    if (Number.isNaN(deviceTime.getTime())) {
      throw new ApiError('VALIDATION_FAILED', 400, 'Format X-Device-Time tidak valid');
    }

    const parsed = syncPushBodySchema.parse(await c.req.json());
    const out = await handleSyncPush(db, {
      device,
      deviceTime,
      commands: parsed.commands as IncomingSyncCommand[],
      now: getNow(),
    });
    const applied = out.results.filter((r) => r.status === 'applied').length;
    const rejected = out.results.filter((r) => r.status === 'rejected').length;
    if (applied > 0) {
      const hasTableCmd = parsed.commands.some((cmd) => cmd.type.startsWith('table.'));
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
    await requireDeviceAuth(c.req.header('X-Device-Token'));
    const rawCursor = c.req.query('cursor') ?? '0';
    const cursor = Number(rawCursor);
    if (!Number.isInteger(cursor) || cursor < 0) {
      throw new ApiError('VALIDATION_FAILED', 400, 'Parameter cursor harus bilangan bulat >= 0');
    }
    const out = await handleSyncPull(db, cursor);
    return c.json(out);
  });

  app.get('/api/v1/public/receipts/:token', async (c) => {
    const token = c.req.param('token');
    const [order] = await db
      .select()
      .from(orders)
      .where(eq(orders.receiptToken, token))
      .limit(1);
    if (!order) {
      throw new ApiError('NOT_FOUND', 404, 'Struk tidak ditemukan');
    }

    const [items, sessions, orderPayments, storeSettings] = await Promise.all([
      db
        .select()
        .from(orderItems)
        .where(and(eq(orderItems.orderId, order.id), eq(orderItems.status, 'active'))),
      db.select().from(tableSessions).where(eq(tableSessions.orderId, order.id)),
      db.select().from(payments).where(eq(payments.orderId, order.id)),
      db.select().from(settings),
    ]);

    const settingsMap = new Map(storeSettings.map((s) => [s.key, s.value]));

    return c.json({
      store: {
        name: settingsMap.get('store_name') ?? 'Coffee & Cue Makassar',
        address: settingsMap.get('store_address') ?? 'Jl. Pettarani No. 88, Makassar',
      },
      receipt: {
        orderId: order.id,
        receiptToken: order.receiptToken,
        type: order.type,
        dineInTable: order.dineInTable,
        status: order.status,
        subtotal: order.subtotal,
        discount: order.discount,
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

  registerAdminStockRoutes(app, { db, requireAdminAuth, getNow });
  registerTablesRatesRoutes(app, { db, realtimeBus, requireAdminAuth, getNow });
  registerReportsRoutes(app, { db, realtimeBus, requireAdminAuth, getNow });

  return app;
}
