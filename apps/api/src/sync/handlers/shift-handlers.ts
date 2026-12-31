import { randomUUID } from 'node:crypto';
import { and, eq, isNull } from 'drizzle-orm';
import { activityLogs, orders, payments, shiftCashMovements, shifts } from '@coffee-and-cue/db';
import { can } from '@coffee-and-cue/shared';
import { ApiError } from '../../errors.js';
import { verifySyncApprover } from '../helpers.js';
import type { SyncCommandContext } from '../types.js';

export async function applyShiftCommand(
  ctx: SyncCommandContext
): Promise<Record<string, unknown>> {
  const { db, deviceId, cmd, actor, effectiveAt, serverNow } = ctx;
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
      await db.insert(activityLogs).values({
        id: randomUUID(),
        userId: actor.id,
        action: 'shift.open',
        entity: 'shift',
        entityId: shiftId,
        payload: { openingCash },
        createdAt: effectiveAt,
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
          approverUserId: cashMvApproverId,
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

    default:
      throw new ApiError('VALIDATION_FAILED', 400, `Command shift tidak dikenal: ${cmd.type}`);
  }
}
