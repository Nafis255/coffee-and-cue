import { randomUUID } from 'node:crypto';
import { and, eq, inArray, sql } from 'drizzle-orm';
import {
  activityLogs,
  ingredients,
  menuItems,
  orderItems,
  orders,
  recipeLines,
  stockMovements,
  tableSessions,
  users,
} from '@coffee-and-cue/db';
import {
  calculateOrderTotals,
  calculateRecipeHpp,
  can,
  type OrderLineInput,
  type TaxCategory,
  type TaxConfig,
} from '@coffee-and-cue/shared';
import { ApiError, type ErrorCode } from '../errors.js';
import { verifyActorProof } from '../crypto.js';
import { loadTaxConfig } from '../settings-helpers.js';
import type { AppDb, IncomingSyncCommand, MvpCommandType } from './types.js';

export const CLOCK_WARN_THRESHOLD_MS = 5 * 60_000;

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

export function extractCreatedEntityIds(type: MvpCommandType, payload: Record<string, unknown>): string[] {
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

export function extractReferencedEntityIds(type: MvpCommandType, payload: Record<string, unknown>): string[] {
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

export async function computeMenuItemHpp(db: AppDb, menuItemId: string): Promise<number> {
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

export async function insertOrderItems(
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

    if (type === 'sale' && recipes.length > 0) {
      const paidUnitCost = calculateRecipeHpp(recipes);
      if (paidUnitCost !== item.unitCost) {
        await db
          .update(orderItems)
          .set({ unitCost: paidUnitCost })
          .where(eq(orderItems.id, item.id));
      }
    }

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

export const MAX_CLOCK_SKEW_MS = 24 * 60 * 60 * 1000;
export const MAX_FUTURE_DRIFT_MS = 10 * 60 * 1000;
export const MAX_OFFLINE_BACKDATE_MS = 7 * 24 * 60 * 60 * 1000;
export const MAX_DEACTIVATION_GRACE_MS = 24 * 60 * 60 * 1000;

export async function verifySyncApprover(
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
  const proofPayload = {
    mutationId: cmd.mutationId,
    seq: cmd.seq,
    type: cmd.type,
    actorUserId: approver.id,
    occurredAt: cmd.occurredAt,
    payload: cmd.payload,
  };
  const proofValid =
    verifyActorProof(approver.pinProofKey, approverProof, proofPayload) ||
    (!approver.active &&
      approverActiveAtTime &&
      typeof approver.previousPinProofKey === 'string' &&
      approver.previousPinProofKey.length > 0 &&
      verifyActorProof(approver.previousPinProofKey, approverProof, proofPayload));

  if (!approverActiveAtTime || !can(approver.role, requiredPermission) || !proofValid) {
    throw new ApiError('FORBIDDEN', 403, 'Bukti persetujuan manajer tidak valid');
  }
  return approver;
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
