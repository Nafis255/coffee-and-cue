import { randomUUID } from 'node:crypto';
import { and, eq, inArray, isNull, ne, sql } from 'drizzle-orm';
import {
  activityLogs,
  orderItems,
  orders,
  payments,
  shifts,
  tableSessions,
} from '@coffee-and-cue/db';
import { can, formatOrderCode } from '@coffee-and-cue/shared';
import { ApiError } from '../../errors.js';
import { generateReceiptToken, isValidReceiptToken } from '../../crypto.js';
import { loadCashierMaxDiscountBps } from '../../settings-helpers.js';
import {
  insertOrderItems,
  recalculateAndPersistOrder,
  recordStockMovementsForOrder,
  verifySyncApprover,
} from '../helpers.js';
import type { SyncCommandContext } from '../types.js';

export async function applyOrderCommand(
  ctx: SyncCommandContext
): Promise<Record<string, unknown>> {
  const { db, deviceId, cmd, actor, effectiveAt, serverNow } = ctx;
  const p = cmd.payload;

  switch (cmd.type) {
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
      let voidItemApproverId: string | null = null;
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
            const approver = await verifySyncApprover(
              db,
              cmd,
              'pos:discount_over_limit',
              effectiveAt,
              serverNow,
              'Pembatalan item membuat diskon melebihi batas kasir; butuh persetujuan manajer',
              'DISCOUNT_NEEDS_APPROVAL'
            );
            voidItemApproverId = approver.id;
          }
        }
      }

      await db.insert(activityLogs).values({
        id: randomUUID(),
        userId: actor.id,
        approverUserId: voidItemApproverId,
        action: 'order.item_void',
        entity: 'order',
        entityId: orderId,
        payload: {
          itemName: item.nameSnapshot,
          qty: item.qty,
          reason,
        },
        createdAt: effectiveAt,
      });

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
            voidReason: `Digabung ke pesanan #${formatOrderCode(targetOrderId)}`,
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
    default:
      throw new ApiError('VALIDATION_FAILED', 400, `Command order tidak dikenal: ${cmd.type}`);
  }
}
