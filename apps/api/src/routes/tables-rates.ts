import { randomUUID } from 'node:crypto';
import type { Context, Hono } from 'hono';
import { streamSSE } from 'hono/streaming';
import { z } from 'zod';
import { and, eq, isNull } from 'drizzle-orm';
import {
  activityLogs,
  devices,
  orders,
  playTables,
  ratePlans,
  shifts,
  tableSessions,
  users,
} from '@coffee-and-cue/db';
import {
  calculateSessionCharge,
  can,
  validateRatePlans,
  type PermissionAction,
  type RatePlan,
} from '@coffee-and-cue/shared';
import { ApiError } from '../errors.js';
import { generateReceiptToken } from '../crypto.js';
import { nextMasterVersion, recalculateAndPersistOrder, type AppDb } from '../sync-engine.js';
import { loadRateConfig } from '../settings-helpers.js';
import type { RealtimeEventBus } from '../realtime.js';

export type DeviceOrAdminAuth =
  | { kind: 'user'; user: typeof users.$inferSelect }
  | { kind: 'device'; device: typeof devices.$inferSelect };

export interface TablesRatesDeps {
  db: AppDb;
  realtimeBus: RealtimeEventBus;
  requireAdminAuth: (c: Context) => Promise<typeof users.$inferSelect>;
  requireDeviceOrAdminAuth: (c: Context) => Promise<DeviceOrAdminAuth>;
  getNow: () => Date;
}

const MAX_SSE_CONNECTIONS = 100;
const MAX_SSE_PER_PRINCIPAL = 5;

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
  const { db, realtimeBus, requireAdminAuth, requireDeviceOrAdminAuth, getNow } = deps;

  async function requirePermission(c: Context, perm: PermissionAction) {
    const actor = await requireAdminAuth(c);
    if (!can(actor.role, perm)) {
      throw new ApiError('FORBIDDEN', 403, `Peran ${actor.role} tidak memiliki izin ${perm}`);
    }
    return actor;
  }

  const ssePerPrincipal = new Map<string, number>();

  // ==================== REALTIME STREAM (SSE) ====================
  app.get('/api/v1/events', async (c) => {
    const auth = await requireDeviceOrAdminAuth(c);
    const principalKey =
      auth.kind === 'user' ? `user:${auth.user.id}` : `device:${auth.device.id}`;
    const principalCount = ssePerPrincipal.get(principalKey) ?? 0;
    if (principalCount >= MAX_SSE_PER_PRINCIPAL) {
      throw new ApiError(
        'RATE_LIMITED',
        429,
        'Batas koneksi realtime per pengguna/perangkat tercapai.'
      );
    }
    if (realtimeBus.subscriberCount >= MAX_SSE_CONNECTIONS) {
      throw new ApiError(
        'RATE_LIMITED',
        429,
        'Batas koneksi realtime aktif tercapai. Silakan coba lagi sebentar.'
      );
    }
    ssePerPrincipal.set(principalKey, principalCount + 1);

    return streamSSE(c, async (stream) => {
      let closed = false;
      let cleanedUp = false;
      let unsubscribe: (() => void) | null = null;
      const cleanup = () => {
        if (cleanedUp) return;
        cleanedUp = true;
        closed = true;
        unsubscribe?.();
        const cur = ssePerPrincipal.get(principalKey) ?? 1;
        if (cur <= 1) ssePerPrincipal.delete(principalKey);
        else ssePerPrincipal.set(principalKey, cur - 1);
      };

      try {
        await stream.writeSSE({
          event: 'connected',
          data: JSON.stringify({ serverTime: getNow().toISOString() }),
        });

        unsubscribe = realtimeBus.subscribe((evt) => {
          void stream.writeSSE({
            event: evt.type,
            data: JSON.stringify(evt),
          });
        });

        stream.onAbort(cleanup);

        while (!closed) {
          await stream.sleep(25_000);
          if (closed) break;
          // F-13: Re-validate session/device revocation, expiry & RBAC on every heartbeat
          try {
            await requireDeviceOrAdminAuth(c);
          } catch {
            break;
          }
          await stream.writeSSE({
            event: 'ping',
            data: JSON.stringify({ serverTime: getNow().toISOString() }),
          });
        }
      } finally {
        cleanup();
      }
    });
  });

  // ==================== LIVE TABLES OVERVIEW ====================
  app.get('/api/v1/tables/live', async (c) => {
    await requireDeviceOrAdminAuth(c);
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
    const actor = await requirePermission(c, 'admin:tables_rates');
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
    const actor = await requirePermission(c, 'admin:tables_rates');
    const id = c.req.param('id');
    const body = updateTableSchema.parse(await c.req.json());

    const { version: clientVersion, ...fields } = body;
    const { updated, version } = await db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(playTables)
        .where(eq(playTables.id, id))
        .for('update')
        .limit(1);
      if (!existing || existing.deletedAt) {
        throw new ApiError('NOT_FOUND', 404, 'Meja tidak ditemukan');
      }
      if (clientVersion !== undefined && clientVersion !== existing.version) {
        throw new ApiError('VERSION_CONFLICT', 409, 'Data meja telah diubah sesi lain.');
      }

      const nextVer = await nextMasterVersion(tx);
      const [row] = await tx
        .update(playTables)
        .set({ ...fields, version: nextVer })
        .where(and(eq(playTables.id, id), eq(playTables.version, existing.version)))
        .returning();
      if (!row) {
        throw new ApiError('VERSION_CONFLICT', 409, 'Data meja telah diubah sesi lain.');
      }

      await tx.insert(activityLogs).values({
        id: randomUUID(),
        userId: actor.id,
        action: 'table.update',
        entity: 'play_table',
        entityId: id,
        payload: { code: row.code, ...fields },
        createdAt: getNow(),
      });
      return { updated: row, version: nextVer };
    });

    realtimeBus.publish('master.changed', { entity: 'play_tables', version });
    realtimeBus.publish('table.updated', { tableId: id });
    return c.json({ table: updated });
  });

  app.delete('/api/v1/tables/:id', async (c) => {
    const actor = await requirePermission(c, 'admin:tables_rates');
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
    realtimeBus.publish('table.updated', { tableId: id, status: 'deleted' });
    return c.json({ id, deletedAt: now.toISOString() });
  });

  // ==================== DIRECT LIVE TABLE ACTIONS (POS/ADMIN) ====================
  app.post('/api/v1/tables/:id/start', async (c) => {
    const auth = await requireDeviceOrAdminAuth(c);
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

    // F-20: Scope shift lookup to caller device when authenticated as a POS device
    const [openShift] =
      auth.kind === 'device'
        ? await db
            .select()
            .from(shifts)
            .where(and(isNull(shifts.closedAt), eq(shifts.deviceId, auth.device.id)))
            .limit(1)
        : await db.select().from(shifts).where(isNull(shifts.closedAt)).limit(1);
    if (!openShift) {
      throw new ApiError('SHIFT_NOT_OPEN', 422, 'Belum ada shift kasir yang terbuka');
    }

    const now = getNow();
    const orderId = randomUUID();
    const sessionId = randomUUID();
    const receiptToken = generateReceiptToken();
    const actorUserId = auth.kind === 'user' ? auth.user.id : openShift.userId;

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

      await tx.insert(activityLogs).values({
        id: randomUUID(),
        userId: actorUserId,
        action: 'table.start',
        entity: 'table_session',
        entityId: sessionId,
        payload: {
          tableId,
          tableCode: tableRow.code,
          orderId,
          source: auth.kind,
        },
        createdAt: now,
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
    const auth = await requireDeviceOrAdminAuth(c);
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

    const [ord] = await db.select().from(orders).where(eq(orders.id, fromSession.orderId)).limit(1);
    const [ordShift] = ord
      ? await db.select().from(shifts).where(eq(shifts.id, ord.shiftId)).limit(1)
      : [undefined];
    const actorUserId = auth.kind === 'user' ? auth.user.id : ordShift?.userId ?? null;

    const now = getNow();
    const toSessionId = randomUUID();
    let chargeAmount = 0;

    if (fromSession.plannedMinutes && fromSession.plannedMinutes > 0) {
      // F-18: Disallow free cross-tier Regular->VIP prepaid move unless manager/owner
      if (
        fromTable.type !== toTable.type &&
        !(auth.kind === 'user' && can(auth.user.role, 'pos:discount_over_limit'))
      ) {
        throw new ApiError(
          'FORBIDDEN',
          403,
          'Pindah meja paket lintas tipe (Regular/VIP) memerlukan otorisasi manajer/owner'
        );
      }
      const elapsedMin = Math.max(
        0,
        Math.floor((now.getTime() - fromSession.startedAt.getTime()) / 60_000)
      );
      const remainingMin = Math.max(1, fromSession.plannedMinutes - elapsedMin);
      chargeAmount = fromSession.amount;

      await db.transaction(async (tx) => {
        await tx
          .update(tableSessions)
          .set({ endedAt: now })
          .where(eq(tableSessions.id, fromSession.id));

        await tx.insert(tableSessions).values({
          id: toSessionId,
          tableId: toTable.id,
          orderId: fromSession.orderId,
          taxCategory: toTable.taxCategory,
          startedAt: now,
          plannedMinutes: remainingMin,
          amount: 0,
          rateBreakdown: [{ note: 'transferred_prepaid', fromSessionId: fromSession.id }],
        });

        if (actorUserId) {
          await tx.insert(activityLogs).values({
            id: randomUUID(),
            userId: actorUserId,
            action: 'table.move',
            entity: 'table_session',
            entityId: toSessionId,
            payload: { fromTableId, toTableId: toTable.id, fromSessionId: fromSession.id, prepaid: true },
            createdAt: now,
          });
        }
      });
    } else {
      const dbPlans = await db.select().from(ratePlans).where(isNull(ratePlans.deletedAt));
      const rateConfig = await loadRateConfig(db);
      const endAt = now.getTime() > fromSession.startedAt.getTime() ? now : fromSession.startedAt;
      let rateRows: unknown[] = [];
      try {
        const charge = calculateSessionCharge({
          tableType: fromTable.type,
          startedAt: fromSession.startedAt,
          endedAt: endAt,
          ratePlans: toSharedRatePlans(dbPlans),
          ...rateConfig,
          minimumMinutes: 0,
        });
        chargeAmount = charge.totalAmount;
        rateRows = charge.rows;
      } catch (err) {
        // F-18: Propagate rate calculation errors instead of silently zeroing accumulated charges
        throw new ApiError(
          'NO_RATE_FOR_TIME',
          422,
          err instanceof Error ? err.message : 'Tarif tidak ditemukan untuk perpindahan meja'
        );
      }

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

        if (ord && ord.status === 'open') {
          await recalculateAndPersistOrder(tx, fromSession.orderId);
        }

        if (actorUserId) {
          await tx.insert(activityLogs).values({
            id: randomUUID(),
            userId: actorUserId,
            action: 'table.move',
            entity: 'table_session',
            entityId: toSessionId,
            payload: {
              fromTableId,
              toTableId: toTable.id,
              fromSessionId: fromSession.id,
              previousAmount: chargeAmount,
            },
            createdAt: now,
          });
        }
      });
    }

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
    const auth = await requireDeviceOrAdminAuth(c);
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

    const [ord] = await db.select().from(orders).where(eq(orders.id, session.orderId)).limit(1);
    const [ordShift] = ord
      ? await db.select().from(shifts).where(eq(shifts.id, ord.shiftId)).limit(1)
      : [undefined];
    const actorUserId = auth.kind === 'user' ? auth.user.id : ordShift?.userId ?? null;

    const now = getNow();
    let finalAmount: number;
    let finalBilledMinutes: number;
    let finalRows: unknown[];

    const isTransferredPrepaid =
      session.plannedMinutes !== null &&
      session.plannedMinutes > 0 &&
      Array.isArray(session.rateBreakdown) &&
      session.rateBreakdown.some(
        (row) =>
          typeof row === 'object' &&
          row !== null &&
          (row as { note?: string }).note === 'transferred_prepaid'
      );

    if (isTransferredPrepaid) {
      // Preserve any extension charges accumulated after transfer (matches table-handlers.ts)
      finalAmount = session.amount > 0 ? session.amount : 0;
      finalBilledMinutes = session.plannedMinutes ?? 0;
      finalRows = Array.isArray(session.rateBreakdown) ? session.rateBreakdown : [];
    } else if (session.plannedMinutes && session.plannedMinutes > 0 && session.amount > 0) {
      // Option A: package duration fee locked at start/extend
      finalAmount = session.amount;
      finalBilledMinutes = session.plannedMinutes;
      finalRows = Array.isArray(session.rateBreakdown) ? session.rateBreakdown : [];
    } else {
      const dbPlans = await db.select().from(ratePlans).where(isNull(ratePlans.deletedAt));
      const rateConfig = await loadRateConfig(db);
      const endAt =
        now.getTime() > session.startedAt.getTime()
          ? now
          : new Date(session.startedAt.getTime() + 60_000);

      let charge: ReturnType<typeof calculateSessionCharge>;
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
      finalAmount = charge.totalAmount;
      finalBilledMinutes = charge.billedMinutes;
      finalRows = charge.rows;
    }

    let orderTotal = ord?.total ?? finalAmount;
    await db.transaction(async (tx) => {
      await tx
        .update(tableSessions)
        .set({ endedAt: now, amount: finalAmount, rateBreakdown: finalRows })
        .where(eq(tableSessions.id, session.id));

      // F-18: Never mutate totals of already-paid or voided orders
      if (ord && ord.status === 'open') {
        const totals = await recalculateAndPersistOrder(tx, session.orderId);
        orderTotal = totals.total;
      }

      if (actorUserId) {
        await tx.insert(activityLogs).values({
          id: randomUUID(),
          userId: actorUserId,
          action: 'table.end',
          entity: 'table_session',
          entityId: session.id,
          payload: { tableId, orderId: session.orderId, amount: finalAmount },
          createdAt: now,
        });
      }
    });

    realtimeBus.publish('table.updated', { tableId, sessionId: session.id, status: 'available' });
    realtimeBus.publish('order.updated', { orderId: session.orderId, total: orderTotal });

    return c.json({
      sessionId: session.id,
      orderId: session.orderId,
      amount: finalAmount,
      billedMinutes: finalBilledMinutes,
      rows: finalRows,
      orderTotal,
    });
  });

  // ==================== MASTER RATE PLANS CRUD (ANTI-OVERLAP) ====================
  app.get('/api/v1/rate-plans', async (c) => {
    await requireDeviceOrAdminAuth(c);
    const rows = await db.select().from(ratePlans).where(isNull(ratePlans.deletedAt));
    return c.json({ ratePlans: rows });
  });

  app.post('/api/v1/rate-plans', async (c) => {
    const actor = await requirePermission(c, 'admin:tables_rates');
    const body = createRatePlanSchema.parse(await c.req.json());

    const existingPlans = await db.select().from(ratePlans).where(isNull(ratePlans.deletedAt));
    const id = randomUUID();
    const candidatePlans: RatePlan[] = [
      ...toSharedRatePlans(existingPlans),
      { id, ...body },
    ];

    const rateConfig = await loadRateConfig(db);
    try {
      validateRatePlans(candidatePlans, rateConfig.operationalDayStartHour);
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
    const actor = await requirePermission(c, 'admin:tables_rates');
    const id = c.req.param('id');
    const body = updateRatePlanSchema.parse(await c.req.json());

    const { updated, version } = await db.transaction(async (tx) => {
      const existingPlans = await tx
        .select()
        .from(ratePlans)
        .where(isNull(ratePlans.deletedAt))
        .for('update');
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

      const rateConfig = await loadRateConfig(tx);
      try {
        validateRatePlans(candidatePlans, rateConfig.operationalDayStartHour);
      } catch (err) {
        throw new ApiError(
          'RATE_PLAN_INVALID',
          422,
          err instanceof Error ? err.message : 'Paket tarif tumpang tindih atau rentang jam tidak valid'
        );
      }

      const nextVer = await nextMasterVersion(tx);
      const [row] = await tx
        .update(ratePlans)
        .set({ ...merged, version: nextVer })
        .where(and(eq(ratePlans.id, id), eq(ratePlans.version, target.version)))
        .returning();
      if (!row) {
        throw new ApiError('VERSION_CONFLICT', 409, 'Paket tarif telah diubah sesi lain.');
      }

      await tx.insert(activityLogs).values({
        id: randomUUID(),
        userId: actor.id,
        action: 'rate_plan.update',
        entity: 'rate_plan',
        entityId: id,
        payload: merged,
        createdAt: getNow(),
      });
      return { updated: row, version: nextVer };
    });

    realtimeBus.publish('master.changed', { entity: 'rate_plans', version });
    return c.json({ ratePlan: updated });
  });

  app.delete('/api/v1/rate-plans/:id', async (c) => {
    const actor = await requirePermission(c, 'admin:tables_rates');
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
