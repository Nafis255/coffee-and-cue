import { randomUUID } from 'node:crypto';
import { and, asc, desc, eq, gt, inArray, isNull, lte, ne, sql } from 'drizzle-orm';
import type { PgDatabase } from 'drizzle-orm/pg-core';
import {
  activityLogs,
  devices,
  ingredients,
  menuItems,
  orderItems,
  orders,
  payments,
  playTables,
  ratePlans,
  recipeLines,
  settings,
  shiftCashMovements,
  shifts,
  stockMovements,
  syncMutations,
  tableSessions,
  users,
} from '@coffee-and-cue/db';
import {
  calculateOrderTotals,
  calculateRecipeHpp,
  calculateSessionCharge,
  can,
  type OrderLineInput,
  type RatePlan,
  type TaxCategory,
  type TaxConfig,
} from '@coffee-and-cue/shared';
import { ApiError, type ErrorCode } from './errors.js';
import { generateReceiptToken, isValidReceiptToken, verifyActorProof } from './crypto.js';
import {
  ALLOWED_SETTING_KEYS,
  loadCashierMaxDiscountBps,
  loadRateConfig,
  loadTaxConfig,
} from './settings-helpers.js';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AppDb = PgDatabase<any, any, any>;

export const MVP_COMMAND_TYPES = [
  'shift.open',
  'shift.cashMovement',
  'shift.close',
  'order.create',
  'order.addItems',
  'order.voidItem',
  'order.applyDiscount',
  'order.split',
  'order.merge',
  'order.pay',
  'order.void',
  'table.start',
  'table.extend',
  'table.move',
  'table.end',
  'receipt.reprint',
] as const;

export type MvpCommandType = (typeof MVP_COMMAND_TYPES)[number];

export interface IncomingSyncCommand {
  mutationId: string;
  seq: number;
  type: MvpCommandType;
  actorUserId: string;
  actorProof: string;
  occurredAt: string;
  skewAtCreationMs?: number;
  retryOf?: string;
  approverUserId?: string;
  approverProof?: string;
  payload: Record<string, unknown>;
}

export interface CommandResultEntry {
  mutationId: string;
  seq: number;
  status: 'applied' | 'duplicate' | 'rejected';
  result?: Record<string, unknown>;
  error?: {
    code: ErrorCode;
    message: string;
    details?: Record<string, unknown>;
  };
}

export interface SyncPushOutput {
  serverTime: string;
  clockWarning?: {
    skewMs: number;
    message: string;
  };
  results: CommandResultEntry[];
}

export interface SyncPullOutput {
  serverTime: string;
  cursor: number;
  nextCursor: number;
  hasMore: boolean;
  changes: {
    menuItems: Array<typeof menuItems.$inferSelect>;
    playTables: Array<typeof playTables.$inferSelect>;
    ratePlans: Array<typeof ratePlans.$inferSelect>;
    users: Array<
      Omit<
        typeof users.$inferSelect,
        'pinProofKey' | 'previousPinProofKey' | 'pinVerifier' | 'passwordHash' | 'sessionVersion'
      >
    >;
    settings: Array<typeof settings.$inferSelect>;
  };
  activeSessions: Array<typeof tableSessions.$inferSelect>;
  activeShift: {
    id: string;
    userId: string;
    userName: string;
    openedAt: string;
    openingCash: number;
    cashMovements: Array<{
      id: string;
      type: 'in' | 'out';
      amount: number;
      note: string;
      userId: string;
      userName: string;
      createdAt: string;
    }>;
  } | null;
  openOrders: Array<
    typeof orders.$inferSelect & {
      items: Array<typeof orderItems.$inferSelect>;
    }
  >;
}

const CLOCK_WARN_THRESHOLD_MS = 5 * 60_000;

/**
 * Per-device serialization lock so concurrent pushes from the same device
 * execute strictly sequentially (TDD §2.2, §9.3 #9).
 */
const deviceLocks = new Map<string, Promise<unknown>>();

export async function withDeviceLock<T>(deviceId: string, fn: () => Promise<T>): Promise<T> {
  const prev = deviceLocks.get(deviceId) ?? Promise.resolve();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const tail = prev.then(() => gate);
  deviceLocks.set(deviceId, tail);

  await prev;
  try {
    return await fn();
  } finally {
    release();
    if (deviceLocks.get(deviceId) === tail) {
      deviceLocks.delete(deviceId);
    }
  }
}

export async function recalculateAndPersistOrder(db: AppDb, orderId: string, discountOverride?: number) {
  const [order] = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
  if (!order) {
    throw new ApiError('NOT_FOUND', 404, `Order ${orderId} not found`);
  }

  const items = await db.select().from(orderItems).where(eq(orderItems.orderId, orderId));
  const sessions = await db.select().from(tableSessions).where(eq(tableSessions.orderId, orderId));

  const lines: OrderLineInput[] = items.map((it) => ({
    id: it.id,
    qty: it.qty,
    unitPrice: it.unitPrice,
    taxCategory: it.taxCategory as TaxCategory,
    status: it.status,
  }));

  for (const ses of sessions) {
    if (ses.amount > 0) {
      lines.push({
        id: `session:${ses.id}`,
        qty: 1,
        unitPrice: ses.amount,
        taxCategory: ses.taxCategory as TaxCategory,
        status: 'active',
      });
    }
  }

  const discount = discountOverride ?? order.discount;
  const taxConfig = await loadTaxConfig(db);

  let totals: ReturnType<typeof calculateOrderTotals>;
  try {
    totals = calculateOrderTotals(lines, discount, taxConfig);
  } catch (err) {
    if (err instanceof RangeError && err.message.includes('DISCOUNT_EXCEEDS_SUBTOTAL')) {
      throw new ApiError('DISCOUNT_EXCEEDS_SUBTOTAL', 422, 'Diskon melebihi subtotal pesanan');
    }
    throw err;
  }

  await db
    .update(orders)
    .set({
      subtotal: totals.subtotal,
      discount: totals.discount,
      service: totals.service,
      tax: totals.tax,
      total: totals.total,
      taxBreakdown: totals.taxBreakdown,
      version: order.version + 1,
    })
    .where(eq(orders.id, orderId));

  return totals;
}

function extractCreatedEntityIds(type: MvpCommandType, payload: Record<string, unknown>): string[] {
  const ids: string[] = [];
  if (type === 'shift.open' && typeof payload.shiftId === 'string') ids.push(payload.shiftId);
  if (type === 'order.create' && typeof payload.orderId === 'string') ids.push(payload.orderId);
  if (type === 'order.split' && typeof payload.newOrderId === 'string') ids.push(payload.newOrderId);
  if (type === 'table.start') {
    if (typeof payload.sessionId === 'string') ids.push(payload.sessionId);
    if (typeof payload.orderId === 'string') ids.push(payload.orderId);
  }
  if (type === 'table.move' && typeof payload.toSessionId === 'string') {
    ids.push(payload.toSessionId);
  }
  return ids;
}

function extractReferencedEntityIds(type: MvpCommandType, payload: Record<string, unknown>): string[] {
  const ids: string[] = [];
  if (
    (type === 'shift.close' || type === 'shift.cashMovement') &&
    typeof payload.shiftId === 'string'
  ) {
    ids.push(payload.shiftId);
  }
  if (type === 'order.create' && typeof payload.shiftId === 'string') ids.push(payload.shiftId);
  if (
    (type === 'order.addItems' ||
      type === 'order.voidItem' ||
      type === 'order.applyDiscount' ||
      type === 'order.pay' ||
      type === 'order.void' ||
      type === 'receipt.reprint') &&
    typeof payload.orderId === 'string'
  ) {
    ids.push(payload.orderId);
  }
  if (type === 'order.pay' && typeof payload.shiftId === 'string') ids.push(payload.shiftId);
  if (type === 'order.split' && typeof payload.sourceOrderId === 'string') {
    ids.push(payload.sourceOrderId);
  }
  if (type === 'order.merge') {
    if (typeof payload.sourceOrderId === 'string') ids.push(payload.sourceOrderId);
    if (typeof payload.targetOrderId === 'string') ids.push(payload.targetOrderId);
  }
  if (type === 'table.start' && typeof payload.shiftId === 'string') ids.push(payload.shiftId);
  if (type === 'table.move' && typeof payload.fromSessionId === 'string') {
    ids.push(payload.fromSessionId);
  }
  if (type === 'table.end' && typeof payload.sessionId === 'string') ids.push(payload.sessionId);
  if (type === 'table.extend' && typeof payload.sessionId === 'string') ids.push(payload.sessionId);
  return ids;
}

async function computeMenuItemHpp(db: AppDb, menuItemId: string): Promise<number> {
  const lines = await db
    .select({
      qty: recipeLines.qty,
      avgCostPer1000: ingredients.avgCostPer1000,
    })
    .from(recipeLines)
    .innerJoin(ingredients, eq(recipeLines.ingredientId, ingredients.id))
    .where(eq(recipeLines.menuItemId, menuItemId));

  return calculateRecipeHpp(lines);
}

async function insertOrderItems(
  db: AppDb,
  orderId: string,
  actorUserId: string,
  effectiveAt: Date,
  rawItems: Array<{ id: string; menuItemId: string; qty: number; unitPrice?: number }>
) {
  for (const item of rawItems) {
    const [menuRow] = await db
      .select()
      .from(menuItems)
      .where(eq(menuItems.id, item.menuItemId))
      .limit(1);
    if (!menuRow) {
      throw new ApiError('NOT_FOUND', 404, `Menu item ${item.menuItemId} not found`);
    }
    if (!Number.isInteger(item.qty) || item.qty <= 0) {
      throw new ApiError('VALIDATION_FAILED', 400, 'Jumlah item harus bilangan bulat positif');
    }

    // F-05: Always enforce server-authoritative menu price (never accept arbitrary client unitPrice)
    const effectivePrice = menuRow.price;

    if (typeof item.unitPrice === 'number' && item.unitPrice !== menuRow.price) {
      await db.insert(activityLogs).values({
        id: randomUUID(),
        userId: actorUserId,
        action: 'sync.price_mismatch',
        entity: 'order_item',
        entityId: item.id,
        payload: {
          orderId,
          menuItemId: menuRow.id,
          commandPrice: item.unitPrice,
          currentPrice: menuRow.price,
          enforcedPrice: effectivePrice,
        },
        createdAt: effectiveAt,
      });
    }

    const unitCost = await computeMenuItemHpp(db, menuRow.id);

    await db.insert(orderItems).values({
      id: item.id,
      orderId,
      menuItemId: menuRow.id,
      nameSnapshot: menuRow.name,
      taxCategory: menuRow.taxCategory,
      qty: item.qty,
      unitPrice: effectivePrice,
      unitCost,
      status: 'active',
    });
  }
}

export async function recordStockMovementsForOrder(
  db: AppDb,
  orderId: string,
  userId: string,
  type: 'sale' | 'void_return',
  effectiveAt: Date
) {
  // V3-HIGH-03: On void_return, reverse the exact original 'sale' stock_movements rows
  // so recipe edits or subsequent HPP changes never corrupt stock/COGS ledgers.
  if (type === 'void_return') {
    const originalSales = await db
      .select()
      .from(stockMovements)
      .where(and(eq(stockMovements.orderId, orderId), eq(stockMovements.type, 'sale')));
    if (originalSales.length > 0) {
      for (const s of originalSales) {
        const returnQty = Math.abs(s.qty);
        if (returnQty <= 0) continue;
        await db.insert(stockMovements).values({
          id: randomUUID(),
          ingredientId: s.ingredientId,
          orderId,
          userId,
          type: 'void_return',
          qty: returnQty,
          unitCostPer1000: s.unitCostPer1000,
          note: `Void return order ${orderId}`,
          createdAt: effectiveAt,
        });
      }
      return;
    }
  }

  const items = await db
    .select()
    .from(orderItems)
    .where(and(eq(orderItems.orderId, orderId), eq(orderItems.status, 'active')));

  const sign = type === 'sale' ? -1 : 1;

  for (const item of items) {
    const recipes = await db
      .select({
        ingredientId: recipeLines.ingredientId,
        qty: recipeLines.qty,
        avgCostPer1000: ingredients.avgCostPer1000,
      })
      .from(recipeLines)
      .innerJoin(ingredients, eq(recipeLines.ingredientId, ingredients.id))
      .where(eq(recipeLines.menuItemId, item.menuItemId));

    for (const r of recipes) {
      await db.insert(stockMovements).values({
        id: randomUUID(),
        ingredientId: r.ingredientId,
        orderId,
        userId,
        type,
        qty: sign * r.qty * item.qty,
        unitCostPer1000: r.avgCostPer1000,
        note: type === 'sale' ? `Sale order ${orderId}` : `Void return order ${orderId}`,
        createdAt: effectiveAt,
      });
    }
  }
}

const MAX_CLOCK_SKEW_MS = 24 * 60 * 60 * 1000;
const MAX_FUTURE_DRIFT_MS = 10 * 60 * 1000;
const MAX_OFFLINE_BACKDATE_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_DEACTIVATION_GRACE_MS = 24 * 60 * 60 * 1000;

async function verifySyncApprover(
  db: AppDb,
  cmd: IncomingSyncCommand,
  requiredPermission: Parameters<typeof can>[1],
  effectiveAt: Date,
  serverNow: Date,
  missingMessage: string,
  missingCode: ErrorCode = 'FORBIDDEN'
): Promise<typeof users.$inferSelect> {
  const p = cmd.payload;
  const approverId =
    cmd.approverUserId ?? (typeof p.approverUserId === 'string' ? p.approverUserId : undefined);
  const approverProof =
    cmd.approverProof ?? (typeof p.approverProof === 'string' ? p.approverProof : undefined);
  if (!approverId || !approverProof) {
    throw new ApiError(missingCode, 403, missingMessage);
  }
  const [approver] = await db.select().from(users).where(eq(users.id, approverId)).limit(1);
  if (!approver) {
    throw new ApiError('FORBIDDEN', 403, 'Bukti persetujuan manajer tidak valid');
  }
  const approverActiveAtTime =
    approver.active ||
    (approver.deactivatedAt !== null &&
      effectiveAt < approver.deactivatedAt &&
      serverNow.getTime() - approver.deactivatedAt.getTime() <= MAX_DEACTIVATION_GRACE_MS);
  if (
    !approverActiveAtTime ||
    !can(approver.role, requiredPermission) ||
    !verifyActorProof(approver.pinProofKey, approverProof, {
      mutationId: cmd.mutationId,
      seq: cmd.seq,
      type: cmd.type,
      actorUserId: approver.id,
      occurredAt: cmd.occurredAt,
      payload: cmd.payload,
    })
  ) {
    throw new ApiError('FORBIDDEN', 403, 'Bukti persetujuan manajer tidak valid');
  }
  return approver;
}

async function applyCommand(
  db: AppDb,
  deviceId: string,
  cmd: IncomingSyncCommand,
  actor: typeof users.$inferSelect,
  effectiveAt: Date,
  serverNow: Date
): Promise<Record<string, unknown>> {
  const p = cmd.payload;

  switch (cmd.type) {
    case 'shift.open': {
      const shiftId = String(p.shiftId ?? '');
      const openingCash = Number(p.openingCash);
      if (!shiftId || !Number.isInteger(openingCash) || openingCash < 0) {
        throw new ApiError('VALIDATION_FAILED', 400, 'shiftId dan openingCash wajib valid');
      }
      const [existingOpen] = await db
        .select()
        .from(shifts)
        .where(and(eq(shifts.deviceId, deviceId), isNull(shifts.closedAt)))
        .limit(1);
      if (existingOpen) {
        throw new ApiError('INVALID_TRANSITION', 422, 'Masih ada shift terbuka di perangkat ini');
      }
      await db.insert(shifts).values({
        id: shiftId,
        userId: actor.id,
        deviceId,
        openedAt: effectiveAt,
        openingCash,
      });
      return { shiftId, openedAt: effectiveAt.toISOString() };
    }

    case 'shift.cashMovement': {
      const shiftId = String(p.shiftId ?? '');
      const movementId = String(p.movementId ?? '');
      const action = p.action === 'delete' ? 'delete' : 'add';
      if (!shiftId || !movementId) {
        throw new ApiError('VALIDATION_FAILED', 400, 'shiftId dan movementId wajib valid');
      }
      const [shiftRow] = await db.select().from(shifts).where(eq(shifts.id, shiftId)).limit(1);
      if (!shiftRow) {
        throw new ApiError('NOT_FOUND', 404, 'Shift tidak ditemukan');
      }
      if (shiftRow.closedAt) {
        throw new ApiError('SHIFT_NOT_OPEN', 422, 'Shift sudah ditutup');
      }
      if (shiftRow.deviceId !== deviceId) {
        throw new ApiError('FORBIDDEN', 403, 'Shift milik perangkat lain tidak dapat diubah');
      }
      let cashMvApproverId: string | null = null;
      if (shiftRow.userId !== actor.id && !can(actor.role, 'admin:reports')) {
        const approver = await verifySyncApprover(
          db,
          cmd,
          'admin:reports',
          effectiveAt,
          serverNow,
          'Perubahan kas pada shift kasir lain memerlukan persetujuan manajer/owner'
        );
        cashMvApproverId = approver.id;
      }

      if (action === 'delete') {
        await db
          .update(shiftCashMovements)
          .set({ deletedAt: effectiveAt })
          .where(and(eq(shiftCashMovements.id, movementId), eq(shiftCashMovements.shiftId, shiftId)));
        await db.insert(activityLogs).values({
          id: randomUUID(),
          userId: actor.id,
          approverUserId: cashMvApproverId,
          action: 'shift.cash_movement_deleted',
          entity: 'shift',
          entityId: shiftId,
          payload: { movementId },
          createdAt: effectiveAt,
        });
        return { shiftId, movementId, deleted: true };
      }

      const movementType = p.movementType === 'in' || p.movementType === 'out' ? p.movementType : null;
      const amount = Number(p.amount);
      const reason = typeof p.reason === 'string' ? p.reason.trim() : '';
      if (!movementType || !Number.isInteger(amount) || amount <= 0 || !reason) {
        throw new ApiError(
          'VALIDATION_FAILED',
          400,
          'movementType (in/out), amount > 0, dan reason wajib diisi'
        );
      }

      const [existingMv] = await db
        .select({ id: shiftCashMovements.id })
        .from(shiftCashMovements)
        .where(eq(shiftCashMovements.id, movementId))
        .limit(1);
      if (!existingMv) {
        await db.insert(shiftCashMovements).values({
          id: movementId,
          shiftId,
          userId: actor.id,
          type: movementType,
          amount,
          reason,
          createdAt: effectiveAt,
        });
        await db.insert(activityLogs).values({
          id: randomUUID(),
          userId: actor.id,
          action: 'shift.cash_movement',
          entity: 'shift',
          entityId: shiftId,
          payload: {
            movementType: movementType === 'in' ? 'Kas Masuk' : 'Kas Keluar',
            amount,
            reason,
          },
          createdAt: effectiveAt,
        });
      }
      return { shiftId, movementId, movementType, amount };
    }

    case 'shift.close': {
      const shiftId = String(p.shiftId ?? '');
      const closingCash = Number(p.closingCash);
      const closeNote = typeof p.closeNote === 'string' ? p.closeNote : null;
      const rawLeftInDrawer = p.leftInDrawer;
      const rawCashDrop = p.cashDrop;
      const leftInDrawer =
        rawLeftInDrawer !== undefined && rawLeftInDrawer !== null ? Number(rawLeftInDrawer) : null;
      const cashDrop =
        rawCashDrop !== undefined && rawCashDrop !== null ? Number(rawCashDrop) : null;

      if (!shiftId || !Number.isInteger(closingCash) || closingCash < 0) {
        throw new ApiError('VALIDATION_FAILED', 400, 'shiftId dan closingCash wajib valid');
      }
      if (leftInDrawer !== null && (!Number.isInteger(leftInDrawer) || leftInDrawer < 0)) {
        throw new ApiError('VALIDATION_FAILED', 400, 'leftInDrawer harus bilangan bulat >= 0');
      }
      if (cashDrop !== null && (!Number.isInteger(cashDrop) || cashDrop < 0)) {
        throw new ApiError('VALIDATION_FAILED', 400, 'cashDrop harus bilangan bulat >= 0');
      }
      const [shiftRow] = await db.select().from(shifts).where(eq(shifts.id, shiftId)).limit(1);
      if (!shiftRow) {
        throw new ApiError('NOT_FOUND', 404, 'Shift tidak ditemukan');
      }
      if (shiftRow.closedAt) {
        throw new ApiError('INVALID_TRANSITION', 422, 'Shift sudah ditutup');
      }
      if (shiftRow.deviceId !== deviceId) {
        throw new ApiError('FORBIDDEN', 403, 'Shift milik perangkat lain tidak dapat ditutup');
      }
      let closeApproverId: string | null = null;
      if (shiftRow.userId !== actor.id && !can(actor.role, 'admin:reports')) {
        const approver = await verifySyncApprover(
          db,
          cmd,
          'admin:reports',
          effectiveAt,
          serverNow,
          'Menutup shift kasir lain memerlukan persetujuan manajer/owner'
        );
        closeApproverId = approver.id;
      }
      await db
        .update(shifts)
        .set({
          closedAt: effectiveAt,
          closingCash,
          leftInDrawer,
          cashDrop,
          closeNote,
        })
        .where(eq(shifts.id, shiftId));
      await db.insert(activityLogs).values({
        id: randomUUID(),
        userId: actor.id,
        approverUserId: closeApproverId,
        action: 'shift.close',
        entity: 'shift',
        entityId: shiftId,
        payload: { closingCash, leftInDrawer, cashDrop },
        createdAt: effectiveAt,
      });
      return { shiftId, closedAt: effectiveAt.toISOString(), leftInDrawer, cashDrop };
    }

    case 'order.create': {
      const orderId = String(p.orderId ?? '');
      const shiftId = String(p.shiftId ?? '');
      const type = p.type as 'dine_in' | 'takeaway' | 'table_play';
      const dineInTable = typeof p.dineInTable === 'string' ? p.dineInTable : null;
      let receiptToken: string;
      if (p.receiptToken !== undefined && p.receiptToken !== null && p.receiptToken !== '') {
        if (typeof p.receiptToken !== 'string' || !isValidReceiptToken(p.receiptToken)) {
          throw new ApiError(
            'VALIDATION_FAILED',
            400,
            'receiptToken harus minimal 24 karakter URL-safe (>= 128-bit)'
          );
        }
        receiptToken = p.receiptToken;
      } else {
        receiptToken = generateReceiptToken();
      }
      const rawItems = Array.isArray(p.items)
        ? (p.items as Array<{ id: string; menuItemId: string; qty: number; unitPrice?: number }>)
        : [];

      if (!orderId || !shiftId || !['dine_in', 'takeaway', 'table_play'].includes(type)) {
        throw new ApiError('VALIDATION_FAILED', 400, 'orderId, shiftId, dan type wajib valid');
      }

      const [shiftRow] = await db.select().from(shifts).where(eq(shifts.id, shiftId)).limit(1);
      if (!shiftRow || shiftRow.closedAt) {
        throw new ApiError('SHIFT_NOT_OPEN', 422, 'Shift tidak terbuka');
      }

      await db.insert(orders).values({
        id: orderId,
        shiftId,
        deviceId,
        type,
        dineInTable,
        status: 'open',
        subtotal: 0,
        discount: 0,
        service: 0,
        tax: 0,
        total: 0,
        taxBreakdown: [],
        receiptToken,
        createdAt: effectiveAt,
      });

      if (rawItems.length > 0) {
        await insertOrderItems(db, orderId, actor.id, effectiveAt, rawItems);
      }

      const totals = await recalculateAndPersistOrder(db, orderId, 0);
      return { orderId, receiptToken, total: totals.total };
    }

    case 'order.addItems': {
      const orderId = String(p.orderId ?? '');
      const rawItems = Array.isArray(p.items)
        ? (p.items as Array<{ id: string; menuItemId: string; qty: number; unitPrice?: number }>)
        : [];
      if (!orderId || rawItems.length === 0) {
        throw new ApiError('VALIDATION_FAILED', 400, 'orderId dan items wajib diisi');
      }
      const [order] = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
      if (!order) throw new ApiError('NOT_FOUND', 404, 'Pesanan tidak ditemukan');
      if (order.status !== 'open') {
        throw new ApiError('ORDER_NOT_OPEN', 422, 'Pesanan sudah tidak terbuka');
      }

      await insertOrderItems(db, orderId, actor.id, effectiveAt, rawItems);
      const totals = await recalculateAndPersistOrder(db, orderId);
      return { orderId, total: totals.total };
    }

    case 'order.voidItem': {
      const orderId = String(p.orderId ?? '');
      const orderItemId = String(p.orderItemId ?? '');
      const reason = typeof p.reason === 'string' ? p.reason.trim() : '';
      if (!reason) {
        throw new ApiError('REASON_REQUIRED', 400, 'Alasan void item wajib diisi');
      }
      const [order] = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
      if (!order) throw new ApiError('NOT_FOUND', 404, 'Pesanan tidak ditemukan');
      if (order.status !== 'open') {
        throw new ApiError('ORDER_NOT_OPEN', 422, 'Pesanan sudah tidak terbuka');
      }
      const [item] = await db
        .select()
        .from(orderItems)
        .where(and(eq(orderItems.id, orderItemId), eq(orderItems.orderId, orderId)))
        .limit(1);
      if (!item) throw new ApiError('NOT_FOUND', 404, 'Item pesanan tidak ditemukan');

      await db
        .update(orderItems)
        .set({ status: 'void', voidReason: reason })
        .where(eq(orderItems.id, orderItemId));

      const totals = await recalculateAndPersistOrder(db, orderId);

      // F-07: Prevent cashier discount-cap bypass via inflate -> applyDiscount -> voidItem
      if (totals.discount > 0 && !can(actor.role, 'pos:discount_over_limit')) {
        const maxDiscountBps = await loadCashierMaxDiscountBps(db);
        const maxCashierDiscount = Math.floor((totals.subtotal * maxDiscountBps) / 10_000);
        if (totals.discount > maxCashierDiscount) {
          const [approvedLog] = await db
            .select({ id: activityLogs.id })
            .from(activityLogs)
            .where(
              and(
                eq(activityLogs.entity, 'order'),
                eq(activityLogs.entityId, orderId),
                eq(activityLogs.action, 'order.discount_approved')
              )
            )
            .limit(1);
          if (!approvedLog) {
            await verifySyncApprover(
              db,
              cmd,
              'pos:discount_over_limit',
              effectiveAt,
              serverNow,
              'Pembatalan item membuat diskon melebihi batas kasir; butuh persetujuan manajer',
              'DISCOUNT_NEEDS_APPROVAL'
            );
          }
        }
      }

      return { orderId, orderItemId, total: totals.total };
    }

    case 'order.applyDiscount': {
      const orderId = String(p.orderId ?? '');
      const discount = Number(p.discount);
      const rawReason = typeof p.reason === 'string' ? p.reason.trim() : '';
      const reason = discount === 0 ? null : rawReason;
      if (!orderId || !Number.isInteger(discount) || discount < 0) {
        throw new ApiError('VALIDATION_FAILED', 400, 'orderId dan discount wajib valid');
      }
      if (discount > 0 && !reason) {
        throw new ApiError('VALIDATION_FAILED', 400, 'Alasan diskon wajib diisi saat diskon > 0');
      }
      const [order] = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
      if (!order) throw new ApiError('NOT_FOUND', 404, 'Pesanan tidak ditemukan');
      if (order.status !== 'open') {
        throw new ApiError('ORDER_NOT_OPEN', 422, 'Pesanan sudah tidak terbuka');
      }
      if (discount > order.subtotal) {
        throw new ApiError('DISCOUNT_EXCEEDS_SUBTOTAL', 422, 'Diskon melebihi subtotal');
      }

      const maxDiscountBps = await loadCashierMaxDiscountBps(db);
      const maxCashierDiscount = Math.floor((order.subtotal * maxDiscountBps) / 10_000);
      let discountApproverId: string | null = null;
      if (discount > maxCashierDiscount) {
        if (can(actor.role, 'pos:discount_over_limit')) {
          discountApproverId = actor.id;
        } else {
          const approver = await verifySyncApprover(
            db,
            cmd,
            'pos:discount_over_limit',
            effectiveAt,
            serverNow,
            'Diskon melebihi batas kasir, butuh persetujuan manajer',
            'DISCOUNT_NEEDS_APPROVAL'
          );
          discountApproverId = approver.id;
        }
      }

      let totals: Awaited<ReturnType<typeof recalculateAndPersistOrder>>;
      if (discount === 0) {
        totals = await recalculateAndPersistOrder(db, orderId, 0);
        await db.update(orders).set({ discountReason: null }).where(eq(orders.id, orderId));
      } else {
        await db.update(orders).set({ discountReason: reason }).where(eq(orders.id, orderId));
        totals = await recalculateAndPersistOrder(db, orderId, discount);
      }
      if (discountApproverId) {
        await db.insert(activityLogs).values({
          id: randomUUID(),
          userId: actor.id,
          approverUserId: discountApproverId,
          action: 'order.discount_approved',
          entity: 'order',
          entityId: orderId,
          payload: { discount: totals.discount, subtotal: totals.subtotal, reason },
          createdAt: effectiveAt,
        });
      }
      return { orderId, discount: totals.discount, total: totals.total };
    }

    case 'order.pay': {
      const orderId = String(p.orderId ?? '');
      const shiftId = String(p.shiftId ?? '');
      const rawPayments = Array.isArray(p.payments)
        ? (p.payments as Array<{
            id: string;
            method: 'cash' | 'qris' | 'transfer' | 'debit';
            amount: number;
            tendered?: number;
            reference?: string;
          }>)
        : [];
      const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      const ALLOWED_METHODS = new Set(['cash', 'qris', 'transfer', 'debit']);

      if (!orderId || !shiftId) {
        throw new ApiError('VALIDATION_FAILED', 400, 'orderId dan shiftId wajib diisi');
      }
      const [shiftRow] = await db.select().from(shifts).where(eq(shifts.id, shiftId)).limit(1);
      if (!shiftRow || shiftRow.closedAt) {
        throw new ApiError('SHIFT_NOT_OPEN', 422, 'Shift kasir belum dibuka atau sudah ditutup');
      }
      if (shiftRow.deviceId !== deviceId) {
        throw new ApiError('FORBIDDEN', 403, 'Pembayaran tidak boleh dicatat ke shift perangkat lain');
      }
      const [order] = await db
        .select()
        .from(orders)
        .where(eq(orders.id, orderId))
        .for('update')
        .limit(1);
      if (!order) throw new ApiError('NOT_FOUND', 404, 'Pesanan tidak ditemukan');
      if (order.status !== 'open') {
        throw new ApiError('ORDER_NOT_OPEN', 422, 'Pesanan sudah tidak terbuka');
      }
      if (order.total > 0 && rawPayments.length === 0) {
        throw new ApiError('VALIDATION_FAILED', 400, 'Minimal satu metode pembayaran wajib diisi');
      }

      for (const pm of rawPayments) {
        if (!pm || typeof pm.id !== 'string' || !UUID_RE.test(pm.id)) {
          throw new ApiError('VALIDATION_FAILED', 400, 'ID pembayaran harus berformat UUID valid');
        }
        if (!ALLOWED_METHODS.has(pm.method)) {
          throw new ApiError('VALIDATION_FAILED', 400, 'Metode pembayaran tidak valid');
        }
        if (!Number.isInteger(pm.amount) || pm.amount < 0 || (order.total > 0 && pm.amount <= 0)) {
          throw new ApiError('VALIDATION_FAILED', 400, 'Nominal pembayaran tidak valid');
        }
        if (
          pm.tendered !== undefined &&
          pm.tendered !== null &&
          (!Number.isInteger(pm.tendered) || pm.tendered < pm.amount)
        ) {
          throw new ApiError(
            'VALIDATION_FAILED',
            400,
            'Nominal uang diterima harus bilangan bulat >= nominal pembayaran'
          );
        }
      }

      const [runningSession] = await db
        .select()
        .from(tableSessions)
        .where(and(eq(tableSessions.orderId, orderId), isNull(tableSessions.endedAt)))
        .limit(1);
      if (runningSession && !runningSession.plannedMinutes) {
        throw new ApiError('TABLE_SESSION_RUNNING', 422, 'Akhiri sesi meja sebelum menyelesaikan pembayaran');
      }

      const sumPaid = rawPayments.reduce((s, pm) => s + pm.amount, 0);
      if (sumPaid !== order.total) {
        throw new ApiError('PAYMENT_MISMATCH', 422, `Total bayar (${sumPaid}) tidak sama dengan tagihan (${order.total})`, {
          expected: order.total,
          actual: sumPaid,
        });
      }

      // F-17: Conditional atomic state transition prevents cross-device double payment
      const [paidOrder] = await db
        .update(orders)
        .set({
          status: 'paid',
          paidAt: effectiveAt,
          version: order.version + 1,
        })
        .where(and(eq(orders.id, orderId), eq(orders.status, 'open')))
        .returning({ id: orders.id });
      if (!paidOrder) {
        throw new ApiError('ORDER_NOT_OPEN', 422, 'Pesanan sudah dibayar atau ditutup perangkat lain');
      }

      for (const pm of rawPayments) {
        // V3-HIGH-02: Complimentary (Rp 0) orders skip inserting 0-amount rows to satisfy CHECK (amount > 0)
        if (pm.amount === 0 && order.total === 0) continue;
        await db.insert(payments).values({
          id: pm.id,
          orderId,
          shiftId,
          method: pm.method,
          amount: pm.amount,
          tendered: pm.tendered ?? null,
          reference: pm.reference ?? null,
          createdAt: effectiveAt,
        });
      }

      await recordStockMovementsForOrder(db, orderId, actor.id, 'sale', effectiveAt);

      return { orderId, status: 'paid', total: order.total, paidAt: effectiveAt.toISOString() };
    }

    case 'order.void': {
      const orderId = String(p.orderId ?? '');
      const reason = typeof p.reason === 'string' ? p.reason.trim() : '';
      if (!reason) {
        throw new ApiError('REASON_REQUIRED', 400, 'Alasan void pesanan wajib diisi');
      }
      const [order] = await db
        .select()
        .from(orders)
        .where(eq(orders.id, orderId))
        .for('update')
        .limit(1);
      if (!order) throw new ApiError('NOT_FOUND', 404, 'Pesanan tidak ditemukan');
      if (order.status === 'void') {
        throw new ApiError('INVALID_TRANSITION', 422, 'Pesanan sudah dibatalkan');
      }

      const activeItems = await db
        .select({ id: orderItems.id })
        .from(orderItems)
        .where(and(eq(orderItems.orderId, orderId), eq(orderItems.status, 'active')));
      const attachedSessions = await db
        .select()
        .from(tableSessions)
        .where(eq(tableSessions.orderId, orderId));

      const requiresManagerVoidApproval =
        order.status === 'paid' || activeItems.length > 0 || attachedSessions.length > 0;

      let approverUserId: string | null = null;
      if (requiresManagerVoidApproval && !can(actor.role, 'pos:void_paid_order')) {
        const approver = await verifySyncApprover(
          db,
          cmd,
          'pos:void_paid_order',
          effectiveAt,
          serverNow,
          order.status === 'paid'
            ? 'Void pesanan lunas memerlukan persetujuan manajer/owner'
            : 'Void pesanan berisi item/sesi aktif memerlukan persetujuan manajer/owner'
        );
        approverUserId = approver.id;
      }

      const wasPaid = order.status === 'paid';
      // F-17: Conditional atomic state transition prevents double void_return stock inflation
      const [voidedOrder] = await db
        .update(orders)
        .set({
          status: 'void',
          voidReason: reason,
          voidedAt: effectiveAt,
          voidedBy: actor.id,
          version: order.version + 1,
        })
        .where(and(eq(orders.id, orderId), ne(orders.status, 'void')))
        .returning({ id: orders.id });
      if (!voidedOrder) {
        throw new ApiError('INVALID_TRANSITION', 422, 'Pesanan sudah dibatalkan');
      }

      // F-21: Close any running billiard sessions attached to the voided order
      for (const ses of attachedSessions) {
        if (!ses.endedAt) {
          await db
            .update(tableSessions)
            .set({ endedAt: effectiveAt, amount: 0 })
            .where(eq(tableSessions.id, ses.id));
        }
      }

      if (wasPaid) {
        await recordStockMovementsForOrder(db, orderId, actor.id, 'void_return', effectiveAt);
      }

      await db.insert(activityLogs).values({
        id: randomUUID(),
        userId: actor.id,
        approverUserId,
        action: 'order.void',
        entity: 'order',
        entityId: orderId,
        payload: { reason, wasPaid, closedSessions: attachedSessions.filter((s) => !s.endedAt).length },
        createdAt: effectiveAt,
      });

      return { orderId, status: 'void' };
    }

    case 'table.start': {
      const sessionId = String(p.sessionId ?? '');
      const tableId = String(p.tableId ?? '');
      const orderId = String(p.orderId ?? '');
      const shiftId = String(p.shiftId ?? '');
      let receiptToken: string;
      if (p.receiptToken !== undefined && p.receiptToken !== null && p.receiptToken !== '') {
        if (typeof p.receiptToken !== 'string' || !isValidReceiptToken(p.receiptToken)) {
          throw new ApiError(
            'VALIDATION_FAILED',
            400,
            'receiptToken harus minimal 24 karakter URL-safe (>= 128-bit)'
          );
        }
        receiptToken = p.receiptToken;
      } else {
        receiptToken = generateReceiptToken();
      }

      if (!sessionId || !tableId || !orderId || !shiftId) {
        throw new ApiError('VALIDATION_FAILED', 400, 'sessionId, tableId, orderId, shiftId wajib diisi');
      }

      const [tableRow] = await db.select().from(playTables).where(eq(playTables.id, tableId)).limit(1);
      if (!tableRow || !tableRow.active || tableRow.deletedAt) {
        throw new ApiError('NOT_FOUND', 404, 'Meja tidak ditemukan atau tidak aktif');
      }

      const [activeSession] = await db
        .select()
        .from(tableSessions)
        .where(and(eq(tableSessions.tableId, tableId), isNull(tableSessions.endedAt)))
        .limit(1);
      if (activeSession) {
        throw new ApiError('TABLE_BUSY', 409, `Meja ${tableRow.code} sedang digunakan`);
      }

      const [existingOrder] = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
      if (!existingOrder) {
        const [shiftRow] = await db.select().from(shifts).where(eq(shifts.id, shiftId)).limit(1);
        if (!shiftRow || shiftRow.closedAt) {
          throw new ApiError('SHIFT_NOT_OPEN', 422, 'Shift tidak terbuka');
        }
        await db.insert(orders).values({
          id: orderId,
          shiftId,
          deviceId,
          type: 'table_play',
          status: 'open',
          subtotal: 0,
          discount: 0,
          service: 0,
          tax: 0,
          total: 0,
          taxBreakdown: [],
          receiptToken,
          createdAt: effectiveAt,
        });
      } else if (existingOrder.status !== 'open') {
        throw new ApiError('ORDER_NOT_OPEN', 422, 'Pesanan sudah tidak terbuka');
      }

      const rawPlanned = p.plannedMinutes;
      const plannedMinutes =
        rawPlanned !== undefined && rawPlanned !== null
          ? Math.round(Number(rawPlanned))
          : null;
      if (
        plannedMinutes !== null &&
        (!Number.isInteger(plannedMinutes) || plannedMinutes <= 0 || plannedMinutes > 1440)
      ) {
        throw new ApiError(
          'VALIDATION_FAILED',
          400,
          'plannedMinutes harus bilangan bulat antara 1 hingga 1440 menit'
        );
      }

      let initialAmount = 0;
      let initialBreakdown: unknown[] = [];
      if (plannedMinutes !== null) {
        const dbPlans = await db.select().from(ratePlans).where(isNull(ratePlans.deletedAt));
        const sharedPlans: RatePlan[] = dbPlans.map((rp) => ({
          id: rp.id,
          name: rp.name,
          tableType: rp.tableType,
          dayType: rp.dayType,
          startTime: rp.startTime,
          endTime: rp.endTime,
          pricePerHour: rp.pricePerHour,
        }));
        const rateConfig = await loadRateConfig(db);
        const plannedEnd = new Date(effectiveAt.getTime() + plannedMinutes * 60_000);
        try {
          const charge = calculateSessionCharge({
            tableType: tableRow.type,
            startedAt: effectiveAt,
            endedAt: plannedEnd,
            ratePlans: sharedPlans,
            ...rateConfig,
          });
          initialAmount = charge.totalAmount;
          initialBreakdown = charge.rows;
        } catch (err) {
          if (
            err instanceof RangeError &&
            (err.message.includes('NO_RATE_FOR_TIME') ||
              err.message.includes('NO_RATE_PLAN_FOR_MINUTE') ||
              err.message.includes('OUTSIDE_OPENING_HOURS'))
          ) {
            throw new ApiError('NO_RATE_FOR_TIME', 422, err.message);
          }
          throw new ApiError('RATE_PLAN_INVALID', 422, err instanceof Error ? err.message : 'Tarif tidak valid');
        }
      }

      await db.insert(tableSessions).values({
        id: sessionId,
        tableId,
        orderId,
        taxCategory: tableRow.taxCategory,
        startedAt: effectiveAt,
        plannedMinutes,
        amount: initialAmount,
        rateBreakdown: initialBreakdown,
      });

      if (plannedMinutes !== null) {
        await recalculateAndPersistOrder(db, orderId);
      }

      return {
        sessionId,
        tableId,
        orderId,
        startedAt: effectiveAt.toISOString(),
        plannedMinutes,
        amount: initialAmount,
      };
    }

    case 'table.extend': {
      const sessionId = String(p.sessionId ?? '');
      const addMinutes = Math.round(Number(p.addMinutes ?? 0));
      if (!sessionId || !Number.isInteger(addMinutes) || addMinutes <= 0 || addMinutes > 1440) {
        throw new ApiError(
          'VALIDATION_FAILED',
          400,
          'sessionId dan addMinutes (1 hingga 1440 menit) wajib diisi'
        );
      }
      const [session] = await db
        .select()
        .from(tableSessions)
        .where(eq(tableSessions.id, sessionId))
        .limit(1);
      if (!session) throw new ApiError('NOT_FOUND', 404, 'Sesi meja tidak ditemukan');
      if (session.endedAt) {
        throw new ApiError('INVALID_TRANSITION', 422, 'Sesi meja sudah berakhir');
      }
      const [ord] = await db.select().from(orders).where(eq(orders.id, session.orderId)).limit(1);
      if (!ord || ord.status !== 'open') {
        throw new ApiError(
          'ORDER_NOT_OPEN',
          422,
          'Pesanan sudah lunas (Prepaid). Akhiri sesi lalu buka paket baru untuk perpanjangan.'
        );
      }
      const [tableRow] = await db
        .select()
        .from(playTables)
        .where(eq(playTables.id, session.tableId))
        .limit(1);
      if (!tableRow) throw new ApiError('NOT_FOUND', 404, 'Meja tidak ditemukan');

      if (session.plannedMinutes === null || session.plannedMinutes <= 0) {
        throw new ApiError(
          'INVALID_TRANSITION',
          422,
          'Perpanjangan durasi hanya berlaku untuk sesi paket (Timer Mundur), bukan sesi Open Time'
        );
      }

      const oldPlannedMinutes = session.plannedMinutes;
      const newPlannedMinutes = oldPlannedMinutes + addMinutes;
      if (newPlannedMinutes > 1440) {
        throw new ApiError(
          'VALIDATION_FAILED',
          400,
          'Total durasi paket sesi tidak boleh melebihi 1440 menit (24 jam)'
        );
      }
      const dbPlans = await db.select().from(ratePlans).where(isNull(ratePlans.deletedAt));
      const sharedPlans: RatePlan[] = dbPlans.map((rp) => ({
        id: rp.id,
        name: rp.name,
        tableType: rp.tableType,
        dayType: rp.dayType,
        startTime: rp.startTime,
        endTime: rp.endTime,
        pricePerHour: rp.pricePerHour,
      }));
      const rateConfig = await loadRateConfig(db);
      const isTransferredPrepaid =
        Array.isArray(session.rateBreakdown) &&
        session.rateBreakdown.some(
          (row) =>
            typeof row === 'object' &&
            row !== null &&
            (row as { note?: string }).note === 'transferred_prepaid'
        );

      const plannedEnd = new Date(session.startedAt.getTime() + newPlannedMinutes * 60_000);
      let charge: ReturnType<typeof calculateSessionCharge>;
      try {
        if (isTransferredPrepaid) {
          // V3-HIGH-01: Only bill the newly added window so transferred remaining minutes are never double-billed
          const extensionStart = new Date(
            session.startedAt.getTime() + oldPlannedMinutes * 60_000
          );
          charge = calculateSessionCharge({
            tableType: tableRow.type,
            startedAt: extensionStart,
            endedAt: plannedEnd,
            ratePlans: sharedPlans,
            ...rateConfig,
            minimumMinutes: 0,
          });
        } else {
          charge = calculateSessionCharge({
            tableType: tableRow.type,
            startedAt: session.startedAt,
            endedAt: plannedEnd,
            ratePlans: sharedPlans,
            ...rateConfig,
          });
        }
      } catch (err) {
        if (
          err instanceof RangeError &&
          (err.message.includes('NO_RATE_FOR_TIME') ||
            err.message.includes('NO_RATE_PLAN_FOR_MINUTE'))
        ) {
          throw new ApiError('NO_RATE_FOR_TIME', 422, err.message);
        }
        throw new ApiError(
          'RATE_PLAN_INVALID',
          422,
          err instanceof Error ? err.message : 'Tarif tidak valid untuk perpanjangan sesi'
        );
      }

      const nextAmount = isTransferredPrepaid ? session.amount + charge.totalAmount : charge.totalAmount;
      const existingRows = Array.isArray(session.rateBreakdown) ? session.rateBreakdown : [];
      const nextBreakdown = isTransferredPrepaid ? [...existingRows, ...charge.rows] : charge.rows;

      await db
        .update(tableSessions)
        .set({
          plannedMinutes: newPlannedMinutes,
          amount: nextAmount,
          rateBreakdown: nextBreakdown,
        })
        .where(eq(tableSessions.id, sessionId));

      const totals = await recalculateAndPersistOrder(db, session.orderId);
      return {
        sessionId,
        plannedMinutes: newPlannedMinutes,
        amount: nextAmount,
        orderTotal: totals.total,
      };
    }

    case 'table.end': {
      const sessionId = String(p.sessionId ?? '');
      if (!sessionId) {
        throw new ApiError('VALIDATION_FAILED', 400, 'sessionId wajib diisi');
      }
      const [session] = await db
        .select()
        .from(tableSessions)
        .where(eq(tableSessions.id, sessionId))
        .limit(1);
      if (!session) throw new ApiError('NOT_FOUND', 404, 'Sesi meja tidak ditemukan');
      if (session.endedAt) {
        throw new ApiError('INVALID_TRANSITION', 422, 'Sesi meja sudah berakhir');
      }

      const [tableRow] = await db
        .select()
        .from(playTables)
        .where(eq(playTables.id, session.tableId))
        .limit(1);
      if (!tableRow) throw new ApiError('NOT_FOUND', 404, 'Meja tidak ditemukan');

      const [ord] = await db.select().from(orders).where(eq(orders.id, session.orderId)).limit(1);

      // Opsi A (Fixed Package / Countdown): lock session amount to plannedMinutes (no overtime charge)
      if (session.plannedMinutes && session.plannedMinutes > 0) {
        const isTransferredPrepaid =
          Array.isArray(session.rateBreakdown) &&
          session.rateBreakdown.some(
            (row) =>
              typeof row === 'object' &&
              row !== null &&
              (row as { note?: string }).note === 'transferred_prepaid'
          );
        let lockedAmount = session.amount;
        let lockedBreakdown = session.rateBreakdown;
        if (
          !isTransferredPrepaid &&
          lockedAmount === 0 &&
          (!Array.isArray(lockedBreakdown) || lockedBreakdown.length === 0)
        ) {
          const dbPlans = await db.select().from(ratePlans).where(isNull(ratePlans.deletedAt));
          const sharedPlans: RatePlan[] = dbPlans.map((rp) => ({
            id: rp.id,
            name: rp.name,
            tableType: rp.tableType,
            dayType: rp.dayType,
            startTime: rp.startTime,
            endTime: rp.endTime,
            pricePerHour: rp.pricePerHour,
          }));
          const rateConfig = await loadRateConfig(db);
          const plannedEnd = new Date(session.startedAt.getTime() + session.plannedMinutes * 60_000);
          const charge = calculateSessionCharge({
            tableType: tableRow.type,
            startedAt: session.startedAt,
            endedAt: plannedEnd,
            ratePlans: sharedPlans,
            ...rateConfig,
          });
          lockedAmount = charge.totalAmount;
          lockedBreakdown = charge.rows;
        }

        await db
          .update(tableSessions)
          .set({
            endedAt: effectiveAt,
            amount: lockedAmount,
            rateBreakdown: lockedBreakdown,
          })
          .where(eq(tableSessions.id, sessionId));

        const orderTotal =
          ord && ord.status === 'open'
            ? (await recalculateAndPersistOrder(db, session.orderId)).total
            : ord?.total ?? lockedAmount;

        return {
          sessionId,
          orderId: session.orderId,
          endedAt: effectiveAt.toISOString(),
          amount: lockedAmount,
          billedMinutes: session.plannedMinutes,
          orderTotal,
        };
      }

      const dbPlans = await db.select().from(ratePlans).where(isNull(ratePlans.deletedAt));
      const sharedPlans: RatePlan[] = dbPlans.map((rp) => ({
        id: rp.id,
        name: rp.name,
        tableType: rp.tableType,
        dayType: rp.dayType,
        startTime: rp.startTime,
        endTime: rp.endTime,
        pricePerHour: rp.pricePerHour,
      }));
      const rateConfig = await loadRateConfig(db);

      // F-08: Prevent zero-duration Rp 0 billiard bypass when endedAt === startedAt
      const billableEndedAt =
        effectiveAt.getTime() <= session.startedAt.getTime()
          ? new Date(
              Math.max(serverNow.getTime(), session.startedAt.getTime() + 60_000)
            )
          : effectiveAt;

      let charge: ReturnType<typeof calculateSessionCharge>;
      try {
        charge = calculateSessionCharge({
          tableType: tableRow.type,
          startedAt: session.startedAt,
          endedAt: billableEndedAt,
          ratePlans: sharedPlans,
          ...rateConfig,
        });
      } catch (err) {
        if (
          err instanceof RangeError &&
          (err.message.includes('NO_RATE_FOR_TIME') ||
            err.message.includes('NO_RATE_PLAN_FOR_MINUTE') ||
            err.message.includes('OUTSIDE_OPENING_HOURS'))
        ) {
          throw new ApiError('NO_RATE_FOR_TIME', 422, err.message);
        }
        throw new ApiError('RATE_PLAN_INVALID', 422, err instanceof Error ? err.message : 'Tarif tidak valid');
      }

      await db
        .update(tableSessions)
        .set({
          endedAt: billableEndedAt,
          amount: charge.totalAmount,
          rateBreakdown: charge.rows,
        })
        .where(eq(tableSessions.id, sessionId));

      const totals = await recalculateAndPersistOrder(db, session.orderId);
      return {
        sessionId,
        orderId: session.orderId,
        endedAt: billableEndedAt.toISOString(),
        amount: charge.totalAmount,
        billedMinutes: charge.billedMinutes,
        orderTotal: totals.total,
      };
    }

    case 'table.move': {
      const fromSessionId = String(p.fromSessionId ?? '');
      const toSessionId = String(p.toSessionId ?? '');
      const toTableId = String(p.toTableId ?? '');
      if (!fromSessionId || !toSessionId || !toTableId) {
        throw new ApiError('VALIDATION_FAILED', 400, 'fromSessionId, toSessionId, dan toTableId wajib diisi');
      }

      const [fromSession] = await db
        .select()
        .from(tableSessions)
        .where(eq(tableSessions.id, fromSessionId))
        .limit(1);
      if (!fromSession) throw new ApiError('NOT_FOUND', 404, 'Sesi asal tidak ditemukan');
      if (fromSession.endedAt) {
        throw new ApiError('INVALID_TRANSITION', 422, 'Sesi asal sudah berakhir');
      }

      const [toTable] = await db.select().from(playTables).where(eq(playTables.id, toTableId)).limit(1);
      if (!toTable || !toTable.active || toTable.deletedAt) {
        throw new ApiError('NOT_FOUND', 404, 'Meja tujuan tidak ditemukan');
      }
      const [busyTarget] = await db
        .select()
        .from(tableSessions)
        .where(and(eq(tableSessions.tableId, toTableId), isNull(tableSessions.endedAt)))
        .limit(1);
      if (busyTarget) {
        throw new ApiError('TABLE_BUSY', 409, `Meja tujuan ${toTable.code} sedang digunakan`);
      }

      const [fromTable] = await db
        .select()
        .from(playTables)
        .where(eq(playTables.id, fromSession.tableId))
        .limit(1);
      if (!fromTable) throw new ApiError('NOT_FOUND', 404, 'Meja asal tidak ditemukan');

      if (fromSession.plannedMinutes && fromSession.plannedMinutes > 0) {
        // F-18: Disallow free cross-tier Regular<->VIP prepaid upgrade without manager approval
        if (fromTable.type !== toTable.type && !can(actor.role, 'pos:discount_over_limit')) {
          await verifySyncApprover(
            db,
            cmd,
            'pos:discount_over_limit',
            effectiveAt,
            serverNow,
            'Pindah meja paket lintas tipe (Regular/VIP) memerlukan persetujuan manajer/owner'
          );
        }
        const elapsedMin = Math.max(
          0,
          Math.floor((effectiveAt.getTime() - fromSession.startedAt.getTime()) / 60_000)
        );
        const remainingMin = Math.max(1, fromSession.plannedMinutes - elapsedMin);

        await db
          .update(tableSessions)
          .set({ endedAt: effectiveAt })
          .where(eq(tableSessions.id, fromSessionId));

        await db.insert(tableSessions).values({
          id: toSessionId,
          tableId: toTableId,
          orderId: fromSession.orderId,
          taxCategory: toTable.taxCategory,
          startedAt: effectiveAt,
          plannedMinutes: remainingMin,
          amount: 0,
          rateBreakdown: [{ note: 'transferred_prepaid', fromSessionId }],
        });

        const [ord] = await db
          .select()
          .from(orders)
          .where(eq(orders.id, fromSession.orderId))
          .limit(1);
        const orderTotal =
          ord && ord.status === 'open'
            ? (await recalculateAndPersistOrder(db, fromSession.orderId)).total
            : ord?.total ?? 0;

        return {
          fromSessionId,
          toSessionId,
          toTableId,
          movedAt: effectiveAt.toISOString(),
          fromAmount: fromSession.amount,
          orderTotal,
        };
      }

      const dbPlans = await db.select().from(ratePlans).where(isNull(ratePlans.deletedAt));
      const sharedPlans: RatePlan[] = dbPlans.map((rp) => ({
        id: rp.id,
        name: rp.name,
        tableType: rp.tableType,
        dayType: rp.dayType,
        startTime: rp.startTime,
        endTime: rp.endTime,
        pricePerHour: rp.pricePerHour,
      }));
      const rateConfig = await loadRateConfig(db);

      const moveEndAt =
        effectiveAt.getTime() > fromSession.startedAt.getTime()
          ? effectiveAt
          : fromSession.startedAt;

      let charge: ReturnType<typeof calculateSessionCharge>;
      try {
        charge = calculateSessionCharge({
          tableType: fromTable.type,
          startedAt: fromSession.startedAt,
          endedAt: moveEndAt,
          ratePlans: sharedPlans,
          ...rateConfig,
          // Avoid double-charging 60m minimum across intermediate table moves
          minimumMinutes: 0,
        });
      } catch (err) {
        if (
          err instanceof RangeError &&
          (err.message.includes('NO_RATE_FOR_TIME') ||
            err.message.includes('NO_RATE_PLAN_FOR_MINUTE'))
        ) {
          throw new ApiError('NO_RATE_FOR_TIME', 422, err.message);
        }
        throw new ApiError('RATE_PLAN_INVALID', 422, err instanceof Error ? err.message : 'Tarif tidak valid');
      }

      await db
        .update(tableSessions)
        .set({
          endedAt: moveEndAt,
          amount: charge.totalAmount,
          rateBreakdown: charge.rows,
        })
        .where(eq(tableSessions.id, fromSessionId));

      await db.insert(tableSessions).values({
        id: toSessionId,
        tableId: toTableId,
        orderId: fromSession.orderId,
        taxCategory: toTable.taxCategory,
        startedAt: moveEndAt,
        amount: 0,
        rateBreakdown: [],
      });

      const totals = await recalculateAndPersistOrder(db, fromSession.orderId);
      return {
        fromSessionId,
        toSessionId,
        orderId: fromSession.orderId,
        previousAmount: charge.totalAmount,
        orderTotal: totals.total,
      };
    }

    case 'order.split': {
      const sourceOrderId = String(p.sourceOrderId ?? '').trim();
      const newOrderId = String(p.newOrderId ?? '').trim();
      const rawItemIds = Array.isArray(p.itemIds) ? p.itemIds : [];
      const itemIds = Array.from(
        new Set(rawItemIds.filter((id): id is string => typeof id === 'string' && id.trim().length > 0))
      );
      const newDineInTable =
        typeof p.newDineInTable === 'string' && p.newDineInTable.trim().length > 0
          ? p.newDineInTable.trim().slice(0, 32)
          : null;

      if (!sourceOrderId || !newOrderId || sourceOrderId === newOrderId || itemIds.length === 0) {
        throw new ApiError(
          'VALIDATION_FAILED',
          400,
          'sourceOrderId, newOrderId berbeda, dan minimal satu item wajib diisi'
        );
      }

      let receiptToken: string;
      if (p.newReceiptToken !== undefined && p.newReceiptToken !== null && p.newReceiptToken !== '') {
        if (typeof p.newReceiptToken !== 'string' || !isValidReceiptToken(p.newReceiptToken)) {
          throw new ApiError(
            'VALIDATION_FAILED',
            400,
            'newReceiptToken harus minimal 24 karakter URL-safe (>= 128-bit)'
          );
        }
        receiptToken = p.newReceiptToken;
      } else {
        receiptToken = generateReceiptToken();
      }

      return await db.transaction(async (tx) => {
        const [sourceOrder] = await tx
          .select()
          .from(orders)
          .where(eq(orders.id, sourceOrderId))
          .for('update')
          .limit(1);
        if (!sourceOrder) throw new ApiError('NOT_FOUND', 404, 'Pesanan asal tidak ditemukan');
        if (sourceOrder.status !== 'open') {
          throw new ApiError('ORDER_NOT_OPEN', 422, 'Hanya pesanan terbuka yang bisa dipisah');
        }
        if (sourceOrder.discount > 0) {
          throw new ApiError(
            'INVALID_TRANSITION',
            422,
            'Hapus diskon pada pesanan asal terlebih dahulu sebelum memisah tagihan'
          );
        }

        const activeItems = await tx
          .select()
          .from(orderItems)
          .where(and(eq(orderItems.orderId, sourceOrderId), eq(orderItems.status, 'active')));
        const activeIdSet = new Set(activeItems.map((it) => it.id));
        for (const id of itemIds) {
          if (!activeIdSet.has(id)) {
            throw new ApiError(
              'NOT_FOUND',
              404,
              'Salah satu item yang dipilih tidak ditemukan atau sudah dibatalkan'
            );
          }
        }

        const sessions = await tx
          .select({ id: tableSessions.id })
          .from(tableSessions)
          .where(eq(tableSessions.orderId, sourceOrderId));

        if (itemIds.length >= activeItems.length && sessions.length === 0) {
          throw new ApiError(
            'INVALID_TRANSITION',
            422,
            'Minimal sisakan 1 item aktif pada pesanan asal saat memisah tagihan'
          );
        }

        const newType: 'dine_in' | 'takeaway' =
          newDineInTable || sourceOrder.type === 'table_play'
            ? 'dine_in'
            : sourceOrder.type === 'takeaway'
              ? 'takeaway'
              : 'dine_in';

        await tx.insert(orders).values({
          id: newOrderId,
          shiftId: sourceOrder.shiftId,
          deviceId,
          type: newType,
          dineInTable: newDineInTable ?? sourceOrder.dineInTable,
          status: 'open',
          subtotal: 0,
          discount: 0,
          service: 0,
          tax: 0,
          total: 0,
          taxBreakdown: [],
          receiptToken,
          createdAt: effectiveAt,
        });

        await tx
          .update(orderItems)
          .set({ orderId: newOrderId })
          .where(and(eq(orderItems.orderId, sourceOrderId), inArray(orderItems.id, itemIds)));

        const sourceTotals = await recalculateAndPersistOrder(tx, sourceOrderId);
        const newTotals = await recalculateAndPersistOrder(tx, newOrderId, 0);

        await tx.insert(activityLogs).values({
          id: randomUUID(),
          userId: actor.id,
          action: 'order.split',
          entity: 'order',
          entityId: sourceOrderId,
          payload: {
            sourceOrderId,
            newOrderId,
            itemCount: itemIds.length,
            sourceTotal: sourceTotals.total,
            newTotal: newTotals.total,
          },
          createdAt: effectiveAt,
        });

        return {
          sourceOrderId,
          newOrderId,
          receiptToken,
          sourceTotal: sourceTotals.total,
          newTotal: newTotals.total,
        };
      });
    }

    case 'order.merge': {
      const sourceOrderId = String(p.sourceOrderId ?? '').trim();
      const targetOrderId = String(p.targetOrderId ?? '').trim();
      if (!sourceOrderId || !targetOrderId || sourceOrderId === targetOrderId) {
        throw new ApiError(
          'VALIDATION_FAILED',
          400,
          'sourceOrderId dan targetOrderId wajib diisi dan berbeda'
        );
      }

      return await db.transaction(async (tx) => {
        const sortedIds = [sourceOrderId, targetOrderId].sort();
        const lockedRows = [];
        for (const id of sortedIds) {
          const [row] = await tx
            .select()
            .from(orders)
            .where(eq(orders.id, id))
            .for('update')
            .limit(1);
          if (row) lockedRows.push(row);
        }

        const sourceOrder = lockedRows.find((r) => r.id === sourceOrderId);
        const targetOrder = lockedRows.find((r) => r.id === targetOrderId);
        if (!sourceOrder || !targetOrder) {
          throw new ApiError('NOT_FOUND', 404, 'Pesanan asal atau tujuan tidak ditemukan');
        }
        if (sourceOrder.status !== 'open' || targetOrder.status !== 'open') {
          throw new ApiError('ORDER_NOT_OPEN', 422, 'Kedua pesanan harus berstatus terbuka untuk digabung');
        }
        if (sourceOrder.discount > 0) {
          throw new ApiError(
            'INVALID_TRANSITION',
            422,
            'Hapus diskon pada pesanan asal terlebih dahulu sebelum menggabungkan tagihan'
          );
        }

        const sourceItems = await tx
          .select({ id: orderItems.id })
          .from(orderItems)
          .where(and(eq(orderItems.orderId, sourceOrderId), eq(orderItems.status, 'active')));
        const sourceSessions = await tx
          .select({ id: tableSessions.id })
          .from(tableSessions)
          .where(eq(tableSessions.orderId, sourceOrderId));

        if (sourceItems.length > 0) {
          await tx
            .update(orderItems)
            .set({ orderId: targetOrderId })
            .where(and(eq(orderItems.orderId, sourceOrderId), eq(orderItems.status, 'active')));
        }

        if (sourceSessions.length > 0) {
          await tx
            .update(tableSessions)
            .set({ orderId: targetOrderId })
            .where(eq(tableSessions.orderId, sourceOrderId));
          if (targetOrder.type !== 'table_play') {
            await tx
              .update(orders)
              .set({ type: 'table_play' })
              .where(eq(orders.id, targetOrderId));
          }
        }

        await tx
          .update(orders)
          .set({
            status: 'void',
            subtotal: 0,
            discount: 0,
            discountReason: null,
            service: 0,
            tax: 0,
            total: 0,
            taxBreakdown: [],
            voidReason: `Digabung ke pesanan #${targetOrderId.slice(0, 6).toUpperCase()}`,
            voidedBy: actor.id,
            voidedAt: effectiveAt,
            version: sourceOrder.version + 1,
          })
          .where(eq(orders.id, sourceOrderId));

        const targetTotals = await recalculateAndPersistOrder(tx, targetOrderId);

        await tx.insert(activityLogs).values({
          id: randomUUID(),
          userId: actor.id,
          action: 'order.merge',
          entity: 'order',
          entityId: targetOrderId,
          payload: {
            sourceOrderId,
            targetOrderId,
            movedItemCount: sourceItems.length,
            movedSessionCount: sourceSessions.length,
            targetTotal: targetTotals.total,
          },
          createdAt: effectiveAt,
        });

        return {
          sourceOrderId,
          targetOrderId,
          movedItemCount: sourceItems.length,
          movedSessionCount: sourceSessions.length,
          targetTotal: targetTotals.total,
        };
      });
    }

    case 'receipt.reprint': {
      const orderId = String(p.orderId ?? '');
      const reason = typeof p.reason === 'string' ? p.reason : 'Cetak ulang kasir';
      const [order] = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
      if (!order) throw new ApiError('NOT_FOUND', 404, 'Pesanan tidak ditemukan');

      await db.insert(activityLogs).values({
        id: randomUUID(),
        userId: actor.id,
        action: 'receipt.reprint',
        entity: 'order',
        entityId: orderId,
        payload: { reason },
        createdAt: effectiveAt,
      });
      return { orderId, reprintedAt: effectiveAt.toISOString() };
    }
  }
}

export async function handleSyncPush(
  db: AppDb,
  params: {
    device: typeof devices.$inferSelect;
    deviceTime: Date;
    commands: IncomingSyncCommand[];
    pendingCount?: number;
    now?: Date;
  }
): Promise<SyncPushOutput> {
  return withDeviceLock(params.device.id, async () => {
    const serverNow = params.now ?? new Date();
    const requestSkewMs = serverNow.getTime() - params.deviceTime.getTime();
    const clockWarning =
      Math.abs(requestSkewMs) > CLOCK_WARN_THRESHOLD_MS
        ? {
            skewMs: requestSkewMs,
            message: `Jam perangkat meleset ${Math.round(requestSkewMs / 1000)} detik dari server`,
          }
        : undefined;

    // Track last effective timestamp for this device to detect backward clock jumps (TDD §9.3 #11)
    const [lastMutation] = await db
      .select({ occurredAt: syncMutations.occurredAt, seq: syncMutations.seq })
      .from(syncMutations)
      .where(and(eq(syncMutations.deviceId, params.device.id), eq(syncMutations.status, 'applied')))
      .orderBy(desc(syncMutations.seq))
      .limit(1);

    let lastEffectiveMs = lastMutation ? lastMutation.occurredAt.getTime() : 0;
    let highestSeq = params.device.lastSeq;

    // Collect entity IDs created by previously rejected commands on this device + in this batch
    const rejectedEntityIds = new Set<string>();
    const prevRejected = await db
      .select({ type: syncMutations.type, payload: syncMutations.payload })
      .from(syncMutations)
      .where(and(eq(syncMutations.deviceId, params.device.id), eq(syncMutations.status, 'rejected')));

    for (const r of prevRejected) {
      for (const id of extractCreatedEntityIds(
        r.type as MvpCommandType,
        (r.payload ?? {}) as Record<string, unknown>
      )) {
        rejectedEntityIds.add(id);
      }
    }

    const results: CommandResultEntry[] = [];

    for (const cmd of params.commands) {
      // 1. Idempotency check on mutationId (TDD §9.3 #1 & #2)
      const [existing] = await db
        .select()
        .from(syncMutations)
        .where(eq(syncMutations.mutationId, cmd.mutationId))
        .limit(1);

      if (existing) {
        results.push({
          mutationId: cmd.mutationId,
          seq: cmd.seq,
          status: 'duplicate',
          result: (existing.result ?? {}) as Record<string, unknown>,
        });
        continue;
      }

      // 2. Load actor user & verify HMAC actorProof (TDD §9.3 #13)
      const [actor] = await db
        .select()
        .from(users)
        .where(eq(users.id, cmd.actorUserId))
        .limit(1);

      const proofParams = {
        mutationId: cmd.mutationId,
        seq: cmd.seq,
        type: cmd.type,
        actorUserId: cmd.actorUserId,
        occurredAt: cmd.occurredAt,
        payload: cmd.payload,
      };
      const allowGracePreviousKey =
        Boolean(actor) &&
        !actor!.active &&
        actor!.deactivatedAt !== null &&
        Boolean(actor!.previousPinProofKey) &&
        serverNow.getTime() - actor!.deactivatedAt!.getTime() <= MAX_DEACTIVATION_GRACE_MS;

      const actorProofOk =
        Boolean(actor) &&
        (verifyActorProof(actor!.pinProofKey, cmd.actorProof, proofParams) ||
          (allowGracePreviousKey &&
            verifyActorProof(actor!.previousPinProofKey, cmd.actorProof, proofParams)));

      if (!actor || !actorProofOk) {
        const errPayload = {
          code: 'FORBIDDEN' as ErrorCode,
          message: 'Bukti aktor (actorProof) tidak valid atau pengguna tidak dikenal',
        };
        if (actor) {
          await db.insert(syncMutations).values({
            mutationId: cmd.mutationId,
            deviceId: params.device.id,
            seq: cmd.seq,
            type: cmd.type,
            actorUserId: actor.id,
            occurredAt: new Date(cmd.occurredAt),
            payload: cmd.payload,
            status: 'rejected',
            result: { error: errPayload },
            retryOf: cmd.retryOf ?? null,
            skewAtCreationMs: cmd.skewAtCreationMs ?? requestSkewMs,
            approverUserId: cmd.approverUserId ?? null,
          });
          if (cmd.seq > highestSeq) highestSeq = cmd.seq;
        }
        for (const eid of extractCreatedEntityIds(cmd.type, cmd.payload)) {
          rejectedEntityIds.add(eid);
        }
        results.push({
          mutationId: cmd.mutationId,
          seq: cmd.seq,
          status: 'rejected',
          error: errPayload,
        });
        continue;
      }

      // 2b. F-09: Enforce pos:operate RBAC on every POS sync command (blocks kitchen role)
      if (!can(actor.role, 'pos:operate')) {
        const errPayload = {
          code: 'FORBIDDEN' as ErrorCode,
          message: `Peran ${actor.role} tidak memiliki izin operasional kasir`,
        };
        await db.insert(syncMutations).values({
          mutationId: cmd.mutationId,
          deviceId: params.device.id,
          seq: cmd.seq,
          type: cmd.type,
          actorUserId: actor.id,
          occurredAt: new Date(cmd.occurredAt),
          payload: cmd.payload,
          status: 'rejected',
          result: { error: errPayload },
          retryOf: cmd.retryOf ?? null,
          skewAtCreationMs: cmd.skewAtCreationMs ?? requestSkewMs,
          approverUserId: cmd.approverUserId ?? null,
        });
        if (cmd.seq > highestSeq) highestSeq = cmd.seq;
        for (const eid of extractCreatedEntityIds(cmd.type, cmd.payload)) {
          rejectedEntityIds.add(eid);
        }
        results.push({
          mutationId: cmd.mutationId,
          seq: cmd.seq,
          status: 'rejected',
          error: errPayload,
        });
        continue;
      }

      // 3. F-08: Clock skew validation, window bounds & monotonicity clamping (TDD §9.3 #5 & #11)
      const rawOccurredAt = new Date(cmd.occurredAt);
      const skewUsedMs = typeof cmd.skewAtCreationMs === 'number' ? cmd.skewAtCreationMs : requestSkewMs;
      const correctedAt = new Date(rawOccurredAt.getTime() + skewUsedMs);
      const clockOutOfBounds =
        Number.isNaN(rawOccurredAt.getTime()) ||
        !Number.isFinite(skewUsedMs) ||
        Math.abs(skewUsedMs) > MAX_CLOCK_SKEW_MS ||
        correctedAt.getTime() > serverNow.getTime() + MAX_FUTURE_DRIFT_MS ||
        correctedAt.getTime() < serverNow.getTime() - MAX_OFFLINE_BACKDATE_MS;

      if (clockOutOfBounds) {
        const errPayload = {
          code: 'VALIDATION_FAILED' as ErrorCode,
          message: 'Timestamp perintah berada di luar batas toleransi waktu server',
        };
        await db.insert(activityLogs).values({
          id: randomUUID(),
          userId: actor.id,
          action: 'sync.clock_anomaly',
          entity: 'device',
          entityId: params.device.id,
          payload: {
            mutationId: cmd.mutationId,
            seq: cmd.seq,
            rawOccurredAt: cmd.occurredAt,
            skewUsedMs,
            rejected: true,
          },
          createdAt: serverNow,
        });
        await db.insert(syncMutations).values({
          mutationId: cmd.mutationId,
          deviceId: params.device.id,
          seq: cmd.seq,
          type: cmd.type,
          actorUserId: actor.id,
          occurredAt: serverNow,
          payload: cmd.payload,
          status: 'rejected',
          result: { error: errPayload },
          retryOf: cmd.retryOf ?? null,
          skewAtCreationMs: Number.isFinite(skewUsedMs) ? Math.trunc(skewUsedMs) : 0,
          approverUserId: cmd.approverUserId ?? null,
        });
        if (cmd.seq > highestSeq) highestSeq = cmd.seq;
        for (const eid of extractCreatedEntityIds(cmd.type, cmd.payload)) {
          rejectedEntityIds.add(eid);
        }
        results.push({
          mutationId: cmd.mutationId,
          seq: cmd.seq,
          status: 'rejected',
          error: errPayload,
        });
        continue;
      }

      let effectiveAt = correctedAt;

      if (lastEffectiveMs > 0 && effectiveAt.getTime() < lastEffectiveMs) {
        const clampedAt = new Date(lastEffectiveMs + 1);
        await db.insert(activityLogs).values({
          id: randomUUID(),
          userId: actor.id,
          action: 'sync.clock_anomaly',
          entity: 'device',
          entityId: params.device.id,
          payload: {
            mutationId: cmd.mutationId,
            seq: cmd.seq,
            rawOccurredAt: rawOccurredAt.toISOString(),
            correctedAt: correctedAt.toISOString(),
            clampedTo: clampedAt.toISOString(),
          },
          createdAt: serverNow,
        });
        effectiveAt = clampedAt;
      }

      // 4. User deactivation check against corrected timestamp + 24h offline grace window (TDD §9.3 #8, F-08)
      if (!actor.active || (actor.deactivatedAt && effectiveAt >= actor.deactivatedAt)) {
        const isAllowedBeforeDeactivation =
          actor.deactivatedAt !== null &&
          effectiveAt < actor.deactivatedAt &&
          serverNow.getTime() - actor.deactivatedAt.getTime() <= MAX_DEACTIVATION_GRACE_MS;

        if (!isAllowedBeforeDeactivation) {
          const errPayload = {
            code: 'USER_INACTIVE' as ErrorCode,
            message: 'Pengguna sudah dinonaktifkan',
          };
          await db.insert(syncMutations).values({
            mutationId: cmd.mutationId,
            deviceId: params.device.id,
            seq: cmd.seq,
            type: cmd.type,
            actorUserId: actor.id,
            occurredAt: effectiveAt,
            payload: cmd.payload,
            status: 'rejected',
            result: { error: errPayload },
            retryOf: cmd.retryOf ?? null,
            skewAtCreationMs: skewUsedMs,
            approverUserId: cmd.approverUserId ?? null,
          });
          if (cmd.seq > highestSeq) highestSeq = cmd.seq;
          for (const eid of extractCreatedEntityIds(cmd.type, cmd.payload)) {
            rejectedEntityIds.add(eid);
          }
          results.push({
            mutationId: cmd.mutationId,
            seq: cmd.seq,
            status: 'rejected',
            error: errPayload,
          });
          continue;
        }
      }

      // 5. Dependency rejection check (TDD §9.3 #3)
      const referencedIds = extractReferencedEntityIds(cmd.type, cmd.payload);
      const brokenDep = referencedIds.find((id) => rejectedEntityIds.has(id));
      if (brokenDep) {
        const errPayload = {
          code: 'DEPENDENCY_REJECTED' as ErrorCode,
          message: `Entitas ketergantungan (${brokenDep}) ditolak pada perintah sebelumnya`,
        };
        await db.insert(syncMutations).values({
          mutationId: cmd.mutationId,
          deviceId: params.device.id,
          seq: cmd.seq,
          type: cmd.type,
          actorUserId: actor.id,
          occurredAt: effectiveAt,
          payload: cmd.payload,
          status: 'rejected',
          result: { error: errPayload },
          retryOf: cmd.retryOf ?? null,
          skewAtCreationMs: skewUsedMs,
          approverUserId: cmd.approverUserId ?? null,
        });
        if (cmd.seq > highestSeq) highestSeq = cmd.seq;
        for (const eid of extractCreatedEntityIds(cmd.type, cmd.payload)) {
          rejectedEntityIds.add(eid);
        }
        results.push({
          mutationId: cmd.mutationId,
          seq: cmd.seq,
          status: 'rejected',
          error: errPayload,
        });
        continue;
      }

      // 6. Execute command inside a transaction so partial writes roll back cleanly
      try {
        const cmdResult = await db.transaction(async (tx) => {
          const appliedRes = await applyCommand(
            tx,
            params.device.id,
            cmd,
            actor,
            effectiveAt,
            serverNow
          );
          await tx.insert(syncMutations).values({
            mutationId: cmd.mutationId,
            deviceId: params.device.id,
            seq: cmd.seq,
            type: cmd.type,
            actorUserId: actor.id,
            occurredAt: effectiveAt,
            payload: cmd.payload,
            status: 'applied',
            result: appliedRes,
            retryOf: cmd.retryOf ?? null,
            skewAtCreationMs: skewUsedMs,
            approverUserId: cmd.approverUserId ?? null,
          });
          return appliedRes;
        });

        lastEffectiveMs = Math.max(lastEffectiveMs, effectiveAt.getTime());
        if (cmd.seq > highestSeq) highestSeq = cmd.seq;

        // If this was a retry of a previously rejected command, remove created entity from rejectedEntityIds
        if (cmd.retryOf) {
          for (const eid of extractCreatedEntityIds(cmd.type, cmd.payload)) {
            rejectedEntityIds.delete(eid);
          }
        }

        results.push({
          mutationId: cmd.mutationId,
          seq: cmd.seq,
          status: 'applied',
          result: cmdResult,
        });
      } catch (err) {
        const apiErr =
          err instanceof ApiError
            ? err
            : new ApiError('INTERNAL', 500, err instanceof Error ? err.message : 'Internal error');

        const errPayload = {
          code: apiErr.code,
          message: apiErr.message,
          ...(apiErr.details ? { details: apiErr.details } : {}),
        };

        await db.insert(syncMutations).values({
          mutationId: cmd.mutationId,
          deviceId: params.device.id,
          seq: cmd.seq,
          type: cmd.type,
          actorUserId: actor.id,
          occurredAt: effectiveAt,
          payload: cmd.payload,
          status: 'rejected',
          result: { error: errPayload },
          retryOf: cmd.retryOf ?? null,
          skewAtCreationMs: skewUsedMs,
          approverUserId: cmd.approverUserId ?? null,
        });
        if (cmd.seq > highestSeq) highestSeq = cmd.seq;

        for (const eid of extractCreatedEntityIds(cmd.type, cmd.payload)) {
          rejectedEntityIds.add(eid);
        }

        results.push({
          mutationId: cmd.mutationId,
          seq: cmd.seq,
          status: 'rejected',
          error: errPayload,
        });
      }
    }

    const remainingPending =
      params.pendingCount !== undefined
        ? Math.max(0, params.pendingCount - results.length)
        : undefined;

    await db
      .update(devices)
      .set({
        lastSeq: highestSeq,
        lastSeenAt: serverNow,
        ...(remainingPending !== undefined ? { pendingCount: remainingPending } : {}),
      })
      .where(eq(devices.id, params.device.id));

    return {
      serverTime: serverNow.toISOString(),
      ...(clockWarning ? { clockWarning } : {}),
      results,
    };
  });
}

export async function handleSyncPull(
  db: AppDb,
  cursor: number,
  limit = 500,
  deviceId?: string
): Promise<SyncPullOutput> {
  const [menuRows, tableRows, rateRows, userRows, settingRows, activeSessions, openOrders] =
    await Promise.all([
      db
        .select()
        .from(menuItems)
        .where(gt(menuItems.version, cursor))
        .orderBy(asc(menuItems.version))
        .limit(limit),
      db
        .select()
        .from(playTables)
        .where(gt(playTables.version, cursor))
        .orderBy(asc(playTables.version))
        .limit(limit),
      db
        .select()
        .from(ratePlans)
        .where(gt(ratePlans.version, cursor))
        .orderBy(asc(ratePlans.version))
        .limit(limit),
      db
        .select({
          id: users.id,
          name: users.name,
          role: users.role,
          email: users.email,
          pinProofSalt: users.pinProofSalt,
          active: users.active,
          deactivatedAt: users.deactivatedAt,
          version: users.version,
          createdAt: users.createdAt,
        })
        .from(users)
        .where(gt(users.version, cursor))
        .orderBy(asc(users.version))
        .limit(limit),
      db
        .select()
        .from(settings)
        .where(gt(settings.version, cursor))
        .orderBy(asc(settings.version))
        .limit(limit),
      db.select().from(tableSessions).where(isNull(tableSessions.endedAt)),
      db.select().from(orders).where(eq(orders.status, 'open')),
    ]);

  const saturatedMaxes: number[] = [];
  if (menuRows.length === limit) saturatedMaxes.push(menuRows[menuRows.length - 1]!.version);
  if (tableRows.length === limit) saturatedMaxes.push(tableRows[tableRows.length - 1]!.version);
  if (rateRows.length === limit) saturatedMaxes.push(rateRows[rateRows.length - 1]!.version);
  if (userRows.length === limit) saturatedMaxes.push(userRows[userRows.length - 1]!.version);
  if (settingRows.length === limit) {
    saturatedMaxes.push(settingRows[settingRows.length - 1]!.version);
  }

  const hasMore = saturatedMaxes.length > 0;
  let nextCursor = cursor;
  let outMenuRows = menuRows;
  let outTableRows = tableRows;
  let outRateRows = rateRows;
  let outUserRows = userRows;
  let outSettingRows = settingRows;

  if (hasMore) {
    // Use the minimum last version across all saturated tables so no table's rows
    // between pages are ever skipped when another table contains higher versions.
    const safeCutoff = Math.min(...saturatedMaxes);
    nextCursor = Math.max(cursor, safeCutoff);
    outMenuRows = menuRows.filter((r) => r.version <= safeCutoff);
    outTableRows = tableRows.filter((r) => r.version <= safeCutoff);
    outRateRows = rateRows.filter((r) => r.version <= safeCutoff);
    outUserRows = userRows.filter((r) => r.version <= safeCutoff);
    outSettingRows = settingRows.filter((r) => r.version <= safeCutoff);
  } else {
    for (const r of menuRows) if (r.version > nextCursor) nextCursor = r.version;
    for (const r of tableRows) if (r.version > nextCursor) nextCursor = r.version;
    for (const r of rateRows) if (r.version > nextCursor) nextCursor = r.version;
    for (const r of userRows) if (r.version > nextCursor) nextCursor = r.version;
    for (const r of settingRows) if (r.version > nextCursor) nextCursor = r.version;
  }

  const openOrderIds = openOrders.map((o) => o.id);
  const openOrderItemRows =
    openOrderIds.length > 0
      ? await db
          .select()
          .from(orderItems)
          .where(inArray(orderItems.orderId, openOrderIds))
      : [];
  const itemsByOrderId = new Map<string, Array<typeof orderItems.$inferSelect>>();
  for (const it of openOrderItemRows) {
    const list = itemsByOrderId.get(it.orderId) ?? [];
    list.push(it);
    itemsByOrderId.set(it.orderId, list);
  }

  let activeShiftPayload: SyncPullOutput['activeShift'] = null;
  if (deviceId) {
    const [openShiftRow] = await db
      .select()
      .from(shifts)
      .where(and(eq(shifts.deviceId, deviceId), isNull(shifts.closedAt)))
      .orderBy(desc(shifts.openedAt))
      .limit(1);
    if (openShiftRow) {
      const [openerUser] = await db
        .select({ id: users.id, name: users.name })
        .from(users)
        .where(eq(users.id, openShiftRow.userId))
        .limit(1);
      const movementRows = await db
        .select()
        .from(shiftCashMovements)
        .where(
          and(eq(shiftCashMovements.shiftId, openShiftRow.id), isNull(shiftCashMovements.deletedAt))
        )
        .orderBy(asc(shiftCashMovements.createdAt));
      const moverIds = Array.from(new Set(movementRows.map((m) => m.userId)));
      const moverUsers =
        moverIds.length > 0
          ? await db
              .select({ id: users.id, name: users.name })
              .from(users)
              .where(inArray(users.id, moverIds))
          : [];
      const moverNameById = new Map(moverUsers.map((u) => [u.id, u.name]));

      activeShiftPayload = {
        id: openShiftRow.id,
        userId: openShiftRow.userId,
        userName: openerUser?.name ?? 'Kasir',
        openedAt:
          openShiftRow.openedAt instanceof Date
            ? openShiftRow.openedAt.toISOString()
            : String(openShiftRow.openedAt),
        openingCash: openShiftRow.openingCash,
        cashMovements: movementRows.map((m) => ({
          id: m.id,
          type: (m.type === 'out' ? 'out' : 'in') as 'in' | 'out',
          amount: m.amount,
          note: m.reason,
          userId: m.userId,
          userName: moverNameById.get(m.userId) ?? 'Kasir',
          createdAt:
            m.createdAt instanceof Date ? m.createdAt.toISOString() : String(m.createdAt),
        })),
      };
    }
  }

  return {
    serverTime: new Date().toISOString(),
    cursor,
    nextCursor,
    hasMore,
    changes: {
      menuItems: outMenuRows,
      playTables: outTableRows,
      ratePlans: outRateRows,
      users: outUserRows,
      settings: outSettingRows.filter((s) => ALLOWED_SETTING_KEYS.has(s.key)),
    },
    activeSessions,
    activeShift: activeShiftPayload,
    openOrders: openOrders.map((o) => ({
      ...o,
      items: itemsByOrderId.get(o.id) ?? [],
    })),
  };
}

function extractExecRows<T>(res: unknown): T[] {
  if (Array.isArray(res)) return res as T[];
  if (res && typeof res === 'object' && 'rows' in res && Array.isArray((res as { rows: unknown }).rows)) {
    return (res as { rows: T[] }).rows;
  }
  return [];
}

/**
 * Atomically bumps global master version via PostgreSQL sequence `master_version_seq`
 * for concurrent admin updates (TDD §9.3 #10, V3-HIGH-05).
 * Safely bootstraps the sequence on in-memory unit-test DBs initialized from 0000_initial.sql only.
 */
export async function nextMasterVersion(db: AppDb): Promise<number> {
  const regRes = await db.execute(
    sql`SELECT to_regclass('public.master_version_seq')::text AS reg`
  );
  const reg = extractExecRows<{ reg: string | null }>(regRes)[0]?.reg;
  if (!reg) {
    await db.execute(sql`CREATE SEQUENCE IF NOT EXISTS master_version_seq START WITH 1 INCREMENT BY 1`);
    await db.execute(sql`
      SELECT setval(
        'master_version_seq',
        GREATEST(
          COALESCE((SELECT MAX(version) FROM menu_items), 1),
          COALESCE((SELECT MAX(version) FROM play_tables), 1),
          COALESCE((SELECT MAX(version) FROM rate_plans), 1),
          COALESCE((SELECT MAX(version) FROM users), 1),
          COALESCE((SELECT MAX(version) FROM settings), 1),
          1
        ),
        true
      )
    `);
  }
  const nextRes = await db.execute(sql`SELECT nextval('master_version_seq')::int AS v`);
  const nextVal = Number(extractExecRows<{ v: number | string }>(nextRes)[0]?.v ?? 2);
  return nextVal;
}

export { lte };
