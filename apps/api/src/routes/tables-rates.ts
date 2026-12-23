import { randomUUID } from 'node:crypto';
import type { Hono } from 'hono';
import { streamSSE } from 'hono/streaming';
import { z } from 'zod';
import { and, eq, isNull } from 'drizzle-orm';
import {
  activityLogs,
  devices,
  orders,
  playTables,
  ratePlans,
  settings,
  shifts,
  tableSessions,
  users,
} from '@coffee-and-cue/db';
import {
  calculateOrderTotals,
  calculateSessionCharge,
  can,
  validateRatePlans,
  type PermissionAction,
  type RatePlan,
  type TaxCategory,
} from '@coffee-and-cue/shared';
import { ApiError } from '../errors.js';
import { nextMasterVersion, type AppDb } from '../sync-engine.js';
import type { RealtimeEventBus } from '../realtime.js';

export interface TablesRatesDeps {
  db: AppDb;
  realtimeBus: RealtimeEventBus;
  requireAdminAuth: (authHeader: string | undefined) => Promise<typeof users.$inferSelect>;
  getNow: () => Date;
}

const createTableSchema = z.object({
  code: z.string().trim().min(1).max(24),
  type: z.enum(['regular', 'vip']),
  taxCategory: z.enum(['fnb', 'hiburan', 'hiburan_khusus']).default('hiburan'),
  relayId: z.string().trim().max(40).nullable().optional(),
  active: z.boolean().default(true),
});

const updateTableSchema = createTableSchema.partial().extend({
  version: z.number().int().positive().optional(),
});

const hhmmRegex = /^([01]\d|2[0-3]):[0-5]\d$/;

const createRatePlanSchema = z.object({
  name: z.string().trim().min(2).max(80),
  tableType: z.enum(['regular', 'vip']),
  dayType: z.enum(['weekday', 'weekend', 'all']),
  startTime: z.string().regex(hhmmRegex, 'Format jam harus HH:MM (24 jam)'),
  endTime: z.string().regex(hhmmRegex, 'Format jam harus HH:MM (24 jam)'),
  pricePerHour: z.number().int().min(0),
});

const updateRatePlanSchema = createRatePlanSchema.partial().extend({
  version: z.number().int().positive().optional(),
});

const moveTableSchema = z.object({
  toTableId: z.string().uuid(),
});

async function loadRateConfig(db: AppDb) {
  const rows = await db.select().from(settings);
  const map = new Map(rows.map((r) => [r.key, r.value]));
  const hours = map.get('business_hours') as { open?: string; close?: string } | undefined;
  const holidays = Array.isArray(map.get('holidays')) ? (map.get('holidays') as string[]) : [];
  return {
    openTime: typeof hours?.open === 'string' ? hours.open : '10:00',
    closeTime: typeof hours?.close === 'string' ? hours.close : '02:00',
    roundUpMinutes:
      typeof map.get('rounding_minutes') === 'number' ? (map.get('rounding_minutes') as number) : 15,
    minimumMinutes:
      typeof map.get('minimum_minutes') === 'number' ? (map.get('minimum_minutes') as number) : 60,
    holidays,
  };
}

function toSharedRatePlans(rows: Array<typeof ratePlans.$inferSelect>): RatePlan[] {
  return rows.map((rp) => ({
    id: rp.id,
    name: rp.name,
    tableType: rp.tableType,
    dayType: rp.dayType,
    startTime: rp.startTime,
    endTime: rp.endTime,
    pricePerHour: rp.pricePerHour,
  }));
}

export function registerTablesRatesRoutes(app: Hono, deps: TablesRatesDeps): void {
  const { db, realtimeBus, requireAdminAuth, getNow } = deps;

  async function requirePermission(authHeader: string | undefined, perm: PermissionAction) {
    const actor = await requireAdminAuth(authHeader);
    if (!can(actor.role, perm)) {
      throw new ApiError('FORBIDDEN', 403, `Peran ${actor.role} tidak memiliki izin ${perm}`);
    }
    return actor;
  }

  // ==================== REALTIME STREAM (SSE) ====================
  app.get('/api/v1/events', (c) => {
    return streamSSE(c, async (stream) => {
      await stream.writeSSE({
        event: 'connected',
        data: JSON.stringify({ serverTime: getNow().toISOString() }),
      });

      const unsubscribe = realtimeBus.subscribe((evt) => {
        void stream.writeSSE({
          event: evt.type,
          data: JSON.stringify(evt),
        });
      });

      let closed = false;
      stream.onAbort(() => {
        closed = true;
        unsubscribe();
      });

      while (!closed) {
        await stream.sleep(25_000);
        if (!closed) {
          await stream.writeSSE({
            event: 'ping',
            data: JSON.stringify({ serverTime: getNow().toISOString() }),
          });
        }
      }
    });
  });

  // ==================== LIVE TABLES OVERVIEW ====================
  app.get('/api/v1/tables/live', async (c) => {
    const now = getNow();
    const [tables, activeSessions, dbPlans, rateConfig] = await Promise.all([
      db.select().from(playTables).where(isNull(playTables.deletedAt)),
      db.select().from(tableSessions).where(isNull(tableSessions.endedAt)),
      db.select().from(ratePlans).where(isNull(ratePlans.deletedAt)),
      loadRateConfig(db),
    ]);

    const sharedPlans = toSharedRatePlans(dbPlans);
    const activeByTable = new Map(activeSessions.map((s) => [s.tableId, s]));

    return c.json({
      serverTime: now.toISOString(),
      tables: tables.map((t) => {
        const active = activeByTable.get(t.id);
        let liveCharge: {
          actualMinutes: number;
          billedMinutes: number;
          totalAmount: number;
          rows: unknown[];
        } | null = null;

        if (active) {
          try {
            const endAt =
              active.plannedMinutes && active.plannedMinutes > 0
                ? new Date(active.startedAt.getTime() + active.plannedMinutes * 60_000)
                : now.getTime() > active.startedAt.getTime()
                  ? now
                  : active.startedAt;
            const res = calculateSessionCharge({
              tableType: t.type,
              startedAt: active.startedAt,
              endedAt: endAt,
              ratePlans: sharedPlans,
              ...rateConfig,
            });
            liveCharge = {
              actualMinutes: Math.max(0, Math.ceil((now.getTime() - active.startedAt.getTime()) / 60_000)),
              billedMinutes: active.plannedMinutes ?? res.billedMinutes,
              totalAmount: active.plannedMinutes && active.amount > 0 ? active.amount : res.totalAmount,
              rows: res.rows,
            };
          } catch {
            liveCharge = {
              actualMinutes: Math.max(0, Math.ceil((now.getTime() - active.startedAt.getTime()) / 60_000)),
              billedMinutes: 0,
              totalAmount: 0,
              rows: [],
            };
          }
        }

        return {
          ...t,
          status: active ? 'occupied' : 'available',
          activeSession: active
            ? {
                id: active.id,
                orderId: active.orderId,
                startedAt: active.startedAt.toISOString(),
                plannedMinutes: active.plannedMinutes ?? null,
                liveCharge,
              }
            : null,
        };
      }),
    });
  });

  // ==================== MASTER TABLES CRUD ====================
  app.post('/api/v1/tables', async (c) => {
    const actor = await requirePermission(c.req.header('Authorization'), 'admin:tables_rates');
    const body = createTableSchema.parse(await c.req.json());
    const id = randomUUID();
    const version = await nextMasterVersion(db);

    const [created] = await db
      .insert(playTables)
      .values({
        id,
        code: body.code,
        type: body.type,
        taxCategory: body.taxCategory,
        relayId: body.relayId ?? null,
        active: body.active,
        version,
      })
      .returning();

    await db.insert(activityLogs).values({
      id: randomUUID(),
      userId: actor.id,
      action: 'table.create',
      entity: 'play_table',
      entityId: id,
      payload: body,
      createdAt: getNow(),
    });

    realtimeBus.publish('master.changed', { entity: 'play_tables', version });
    realtimeBus.publish('table.updated', { tableId: id, status: 'available' });

    return c.json({ table: created }, 201);
  });

  app.patch('/api/v1/tables/:id', async (c) => {
    const actor = await requirePermission(c.req.header('Authorization'), 'admin:tables_rates');
    const id = c.req.param('id');
    const body = updateTableSchema.parse(await c.req.json());

    const [existing] = await db.select().from(playTables).where(eq(playTables.id, id)).limit(1);
    if (!existing || existing.deletedAt) {
      throw new ApiError('NOT_FOUND', 404, 'Meja tidak ditemukan');
    }
    if (body.version !== undefined && body.version !== existing.version) {
      throw new ApiError('VERSION_CONFLICT', 409, 'Data meja telah diubah sesi lain.');
    }

    const { version: _clientVersion, ...fields } = body;
    const version = await nextMasterVersion(db);
    const [updated] = await db
      .update(playTables)
      .set({ ...fields, version })
      .where(eq(playTables.id, id))
      .returning();

    realtimeBus.publish('master.changed', { entity: 'play_tables', version });
    realtimeBus.publish('table.updated', { tableId: id });
    return c.json({ table: updated });
  });

  app.delete('/api/v1/tables/:id', async (c) => {
    const actor = await requirePermission(c.req.header('Authorization'), 'admin:tables_rates');
    const id = c.req.param('id');

    const [existing] = await db.select().from(playTables).where(eq(playTables.id, id)).limit(1);
    if (!existing || existing.deletedAt) {
      throw new ApiError('NOT_FOUND', 404, 'Meja tidak ditemukan');
    }

    const [running] = await db
      .select()
      .from(tableSessions)
      .where(and(eq(tableSessions.tableId, id), isNull(tableSessions.endedAt)))
      .limit(1);
    if (running) {
      throw new ApiError('TABLE_SESSION_RUNNING', 422, 'Tidak dapat menghapus meja yang sedang digunakan');
    }

    const now = getNow();
    const version = await nextMasterVersion(db);
    await db
      .update(playTables)
      .set({ deletedAt: now, active: false, version })
      .where(eq(playTables.id, id));

    await db.insert(activityLogs).values({
      id: randomUUID(),
      userId: actor.id,
      action: 'table.delete',
      entity: 'play_table',
      entityId: id,
      payload: { code: existing.code },
      createdAt: now,
    });

    realtimeBus.publish('master.changed', { entity: 'play_tables', version });
    return c.json({ id, deletedAt: now.toISOString() });
  });

  // ==================== DIRECT LIVE TABLE ACTIONS (POS/ADMIN) ====================
  app.post('/api/v1/tables/:id/start', async (c) => {
    const tableId = c.req.param('id');
    const [tableRow] = await db.select().from(playTables).where(eq(playTables.id, tableId)).limit(1);
    if (!tableRow || !tableRow.active || tableRow.deletedAt) {
      throw new ApiError('NOT_FOUND', 404, 'Meja tidak ditemukan atau nonaktif');
    }

    const [busy] = await db
      .select()
      .from(tableSessions)
      .where(and(eq(tableSessions.tableId, tableId), isNull(tableSessions.endedAt)))
      .limit(1);
    if (busy) {
      throw new ApiError('TABLE_BUSY', 409, `Meja ${tableRow.code} sedang digunakan`);
    }

    // Ensure an open shift exists (or pick latest open shift / create fallback demo shift)
    let [openShift] = await db.select().from(shifts).where(isNull(shifts.closedAt)).limit(1);
    if (!openShift) {
      const [anyUser] = await db.select().from(users).limit(1);
      const [anyDev] = await db.select().from(devices).limit(1);
      if (!anyUser || !anyDev) {
        throw new ApiError('SHIFT_NOT_OPEN', 422, 'Belum ada shift atau perangkat aktif');
      }
      const [createdShift] = await db
        .insert(shifts)
        .values({
          id: randomUUID(),
          userId: anyUser.id,
          deviceId: anyDev.id,
          openedAt: getNow(),
          openingCash: 500_000,
        })
        .returning();
      openShift = createdShift!;
    }

    const now = getNow();
    const orderId = randomUUID();
    const sessionId = randomUUID();
    const receiptToken = randomUUID().replace(/-/g, '').slice(0, 12).toUpperCase();

    await db.transaction(async (tx) => {
      await tx.insert(orders).values({
        id: orderId,
        shiftId: openShift.id,
        deviceId: openShift.deviceId,
        type: 'table_play',
        status: 'open',
        subtotal: 0,
        discount: 0,
        service: 0,
        tax: 0,
        total: 0,
        taxBreakdown: [],
        receiptToken,
        createdAt: now,
      });

      await tx.insert(tableSessions).values({
        id: sessionId,
        tableId,
        orderId,
        taxCategory: tableRow.taxCategory,
        startedAt: now,
        amount: 0,
        rateBreakdown: [],
      });
    });

    realtimeBus.publish('table.updated', { tableId, sessionId, orderId, status: 'occupied' });
    realtimeBus.publish('order.updated', { orderId, status: 'open' });

    return c.json(
      { sessionId, orderId, tableId, startedAt: now.toISOString(), receiptToken },
      201
    );
  });

  app.post('/api/v1/tables/:id/move', async (c) => {
    const fromTableId = c.req.param('id');
    const body = moveTableSchema.parse(await c.req.json());

    const [fromSession] = await db
      .select()
      .from(tableSessions)
      .where(and(eq(tableSessions.tableId, fromTableId), isNull(tableSessions.endedAt)))
      .limit(1);
    if (!fromSession) {
      throw new ApiError('NOT_FOUND', 404, 'Tidak ada sesi aktif di meja asal');
    }

    const [fromTable] = await db.select().from(playTables).where(eq(playTables.id, fromTableId)).limit(1);
    const [toTable] = await db.select().from(playTables).where(eq(playTables.id, body.toTableId)).limit(1);
    if (!fromTable || !toTable || !toTable.active || toTable.deletedAt) {
      throw new ApiError('NOT_FOUND', 404, 'Meja tujuan tidak ditemukan');
    }

    const [busyTarget] = await db
      .select()
      .from(tableSessions)
      .where(and(eq(tableSessions.tableId, toTable.id), isNull(tableSessions.endedAt)))
      .limit(1);
    if (busyTarget) {
      throw new ApiError('TABLE_BUSY', 409, `Meja ${toTable.code} sedang digunakan`);
    }

    const now = getNow();
    const dbPlans = await db.select().from(ratePlans).where(isNull(ratePlans.deletedAt));
    const rateConfig = await loadRateConfig(db);

    const endAt = now.getTime() > fromSession.startedAt.getTime() ? now : fromSession.startedAt;
    let chargeAmount = 0;
    let rateRows: unknown[] = [];
    try {
      const charge = calculateSessionCharge({
        tableType: fromTable.type,
        startedAt: fromSession.startedAt,
        endedAt: endAt,
        ratePlans: toSharedRatePlans(dbPlans),
        ...rateConfig,
      });
      chargeAmount = charge.totalAmount;
      rateRows = charge.rows;
    } catch {
      chargeAmount = 0;
      rateRows = [];
    }

    const toSessionId = randomUUID();
    await db.transaction(async (tx) => {
      await tx
        .update(tableSessions)
        .set({ endedAt: now, amount: chargeAmount, rateBreakdown: rateRows })
        .where(eq(tableSessions.id, fromSession.id));

      await tx.insert(tableSessions).values({
        id: toSessionId,
        tableId: toTable.id,
        orderId: fromSession.orderId,
        taxCategory: toTable.taxCategory,
        startedAt: now,
        amount: 0,
        rateBreakdown: [],
      });
    });

    realtimeBus.publish('table.updated', { tableId: fromTableId, status: 'available' });
    realtimeBus.publish('table.updated', {
      tableId: toTable.id,
      sessionId: toSessionId,
      orderId: fromSession.orderId,
      status: 'occupied',
    });

    return c.json({
      fromSessionId: fromSession.id,
      toSessionId,
      orderId: fromSession.orderId,
      previousAmount: chargeAmount,
    });
  });

  app.post('/api/v1/tables/:id/end', async (c) => {
    const tableId = c.req.param('id');
    const [session] = await db
      .select()
      .from(tableSessions)
      .where(and(eq(tableSessions.tableId, tableId), isNull(tableSessions.endedAt)))
      .limit(1);
    if (!session) {
      throw new ApiError('NOT_FOUND', 404, 'Tidak ada sesi aktif di meja ini');
    }

    const [tableRow] = await db.select().from(playTables).where(eq(playTables.id, tableId)).limit(1);
    if (!tableRow) throw new ApiError('NOT_FOUND', 404, 'Meja tidak ditemukan');

    const now = getNow();
    const dbPlans = await db.select().from(ratePlans).where(isNull(ratePlans.deletedAt));
    const rateConfig = await loadRateConfig(db);
    const endAt = now.getTime() > session.startedAt.getTime() ? now : session.startedAt;

    let charge;
    try {
      charge = calculateSessionCharge({
        tableType: tableRow.type,
        startedAt: session.startedAt,
        endedAt: endAt,
        ratePlans: toSharedRatePlans(dbPlans),
        ...rateConfig,
      });
    } catch (err) {
      throw new ApiError(
        'NO_RATE_FOR_TIME',
        422,
        err instanceof Error ? err.message : 'Tarif tidak ditemukan untuk waktu ini'
      );
    }

    await db
      .update(tableSessions)
      .set({ endedAt: now, amount: charge.totalAmount, rateBreakdown: charge.rows })
      .where(eq(tableSessions.id, session.id));

    const allSessions = await db
      .select()
      .from(tableSessions)
      .where(eq(tableSessions.orderId, session.orderId));
    const lines = allSessions
      .filter((s) => s.amount > 0)
      .map((s) => ({
        id: `session:${s.id}`,
        qty: 1,
        unitPrice: s.amount,
        taxCategory: s.taxCategory as TaxCategory,
        status: 'active' as const,
      }));
    const totals = calculateOrderTotals(lines, 0, {
      serviceChargeBps: 500,
      taxRatesBps: { fnb: 1000, hiburan: 1000, hiburan_khusus: 1000 },
    });

    await db
      .update(orders)
      .set({
        subtotal: totals.subtotal,
        service: totals.service,
        tax: totals.tax,
        total: totals.total,
        taxBreakdown: totals.taxBreakdown,
      })
      .where(eq(orders.id, session.orderId));

    realtimeBus.publish('table.updated', { tableId, sessionId: session.id, status: 'available' });
    realtimeBus.publish('order.updated', { orderId: session.orderId, total: totals.total });

    return c.json({
      sessionId: session.id,
      orderId: session.orderId,
      amount: charge.totalAmount,
      billedMinutes: charge.billedMinutes,
      rows: charge.rows,
      orderTotal: totals.total,
    });
  });

  // ==================== MASTER RATE PLANS CRUD (ANTI-OVERLAP) ====================
  app.get('/api/v1/rate-plans', async (c) => {
    const rows = await db.select().from(ratePlans).where(isNull(ratePlans.deletedAt));
    return c.json({ ratePlans: rows });
  });

  app.post('/api/v1/rate-plans', async (c) => {
    const actor = await requirePermission(c.req.header('Authorization'), 'admin:tables_rates');
    const body = createRatePlanSchema.parse(await c.req.json());

    const existingPlans = await db.select().from(ratePlans).where(isNull(ratePlans.deletedAt));
    const id = randomUUID();
    const candidatePlans: RatePlan[] = [
      ...toSharedRatePlans(existingPlans),
      { id, ...body },
    ];

    try {
      validateRatePlans(candidatePlans);
    } catch (err) {
      throw new ApiError(
        'RATE_PLAN_INVALID',
        422,
        err instanceof Error ? err.message : 'Paket tarif tumpang tindih atau rentang jam tidak valid'
      );
    }

    const version = await nextMasterVersion(db);
    const [created] = await db
      .insert(ratePlans)
      .values({ id, ...body, version })
      .returning();

    await db.insert(activityLogs).values({
      id: randomUUID(),
      userId: actor.id,
      action: 'rate_plan.create',
      entity: 'rate_plan',
      entityId: id,
      payload: body,
      createdAt: getNow(),
    });

    realtimeBus.publish('master.changed', { entity: 'rate_plans', version });
    return c.json({ ratePlan: created }, 201);
  });

  app.patch('/api/v1/rate-plans/:id', async (c) => {
    const actor = await requirePermission(c.req.header('Authorization'), 'admin:tables_rates');
    const id = c.req.param('id');
    const body = updateRatePlanSchema.parse(await c.req.json());

    const existingPlans = await db.select().from(ratePlans).where(isNull(ratePlans.deletedAt));
    const target = existingPlans.find((p) => p.id === id);
    if (!target) {
      throw new ApiError('NOT_FOUND', 404, 'Paket tarif tidak ditemukan');
    }
    if (body.version !== undefined && body.version !== target.version) {
      throw new ApiError('VERSION_CONFLICT', 409, 'Paket tarif telah diubah sesi lain.');
    }

    const merged = {
      name: body.name ?? target.name,
      tableType: body.tableType ?? target.tableType,
      dayType: body.dayType ?? target.dayType,
      startTime: body.startTime ?? target.startTime,
      endTime: body.endTime ?? target.endTime,
      pricePerHour: body.pricePerHour ?? target.pricePerHour,
    };

    const candidatePlans: RatePlan[] = existingPlans.map((p) =>
      p.id === id ? { id, ...merged } : toSharedRatePlans([p])[0]!
    );

    try {
      validateRatePlans(candidatePlans);
    } catch (err) {
      throw new ApiError(
        'RATE_PLAN_INVALID',
        422,
        err instanceof Error ? err.message : 'Paket tarif tumpang tindih atau rentang jam tidak valid'
      );
    }

    const version = await nextMasterVersion(db);
    const [updated] = await db
      .update(ratePlans)
      .set({ ...merged, version })
      .where(eq(ratePlans.id, id))
      .returning();

    await db.insert(activityLogs).values({
      id: randomUUID(),
      userId: actor.id,
      action: 'rate_plan.update',
      entity: 'rate_plan',
      entityId: id,
      payload: merged,
      createdAt: getNow(),
    });

    realtimeBus.publish('master.changed', { entity: 'rate_plans', version });
    return c.json({ ratePlan: updated });
  });

  app.delete('/api/v1/rate-plans/:id', async (c) => {
    const actor = await requirePermission(c.req.header('Authorization'), 'admin:tables_rates');
    const id = c.req.param('id');

    const [existing] = await db.select().from(ratePlans).where(eq(ratePlans.id, id)).limit(1);
    if (!existing || existing.deletedAt) {
      throw new ApiError('NOT_FOUND', 404, 'Paket tarif tidak ditemukan');
    }

    const now = getNow();
    const version = await nextMasterVersion(db);
    await db.update(ratePlans).set({ deletedAt: now, version }).where(eq(ratePlans.id, id));

    await db.insert(activityLogs).values({
      id: randomUUID(),
      userId: actor.id,
      action: 'rate_plan.delete',
      entity: 'rate_plan',
      entityId: id,
      payload: { name: existing.name },
      createdAt: now,
    });

    realtimeBus.publish('master.changed', { entity: 'rate_plans', version });
    return c.json({ id, deletedAt: now.toISOString() });
  });
}
