import { randomUUID } from 'node:crypto';
import { and, eq, isNull } from 'drizzle-orm';
import {
  activityLogs,
  orders,
  playTables,
  ratePlans,
  shifts,
  tableSessions,
} from '@coffee-and-cue/db';
import { calculateSessionCharge, can, type RatePlan } from '@coffee-and-cue/shared';
import { ApiError } from '../../errors.js';
import { generateReceiptToken, isValidReceiptToken } from '../../crypto.js';
import { loadRateConfig } from '../../settings-helpers.js';
import { recalculateAndPersistOrder, verifySyncApprover } from '../helpers.js';
import type { SyncCommandContext } from '../types.js';

export async function applyTableCommand(
  ctx: SyncCommandContext
): Promise<Record<string, unknown>> {
  const { db, deviceId, cmd, actor, effectiveAt, serverNow } = ctx;
  const p = cmd.payload;

  switch (cmd.type) {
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

      await db.insert(activityLogs).values({
        id: randomUUID(),
        userId: actor.id,
        action: 'table.start',
        entity: 'play_table',
        entityId: tableId,
        payload: {
          tableCode: tableRow.code,
          plannedMinutes,
          amount: initialAmount,
        },
        createdAt: effectiveAt,
      });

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
      await db.insert(activityLogs).values({
        id: randomUUID(),
        userId: actor.id,
        action: 'table.extend',
        entity: 'play_table',
        entityId: session.tableId,
        payload: {
          tableCode: tableRow.code,
          addMinutes,
          plannedMinutes: newPlannedMinutes,
          amount: nextAmount,
        },
        createdAt: effectiveAt,
      });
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

        await db.insert(activityLogs).values({
          id: randomUUID(),
          userId: actor.id,
          action: 'table.end',
          entity: 'play_table',
          entityId: session.tableId,
          payload: {
            tableCode: tableRow.code,
            billedMinutes: session.plannedMinutes,
            amount: lockedAmount,
          },
          createdAt: effectiveAt,
        });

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
      await db.insert(activityLogs).values({
        id: randomUUID(),
        userId: actor.id,
        action: 'table.end',
        entity: 'play_table',
        entityId: session.tableId,
        payload: {
          tableCode: tableRow.code,
          billedMinutes: charge.billedMinutes,
          amount: charge.totalAmount,
        },
        createdAt: effectiveAt,
      });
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
        let moveApproverId: string | null = null;
        if (fromTable.type !== toTable.type && !can(actor.role, 'pos:discount_over_limit')) {
          const approver = await verifySyncApprover(
            db,
            cmd,
            'pos:discount_over_limit',
            effectiveAt,
            serverNow,
            'Pindah meja paket lintas tipe (Regular/VIP) memerlukan persetujuan manajer/owner'
          );
          moveApproverId = approver.id;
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

        await db.insert(activityLogs).values({
          id: randomUUID(),
          userId: actor.id,
          approverUserId: moveApproverId,
          action: 'table.move',
          entity: 'play_table',
          entityId: toTableId,
          payload: {
            fromTableCode: fromTable.code,
            toTableCode: toTable.code,
            prepaid: true,
          },
          createdAt: effectiveAt,
        });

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
      await db.insert(activityLogs).values({
        id: randomUUID(),
        userId: actor.id,
        action: 'table.move',
        entity: 'play_table',
        entityId: toTableId,
        payload: {
          fromTableCode: fromTable.code,
          toTableCode: toTable.code,
          previousAmount: charge.totalAmount,
        },
        createdAt: effectiveAt,
      });
      return {
        fromSessionId,
        toSessionId,
        orderId: fromSession.orderId,
        previousAmount: charge.totalAmount,
        orderTotal: totals.total,
      };
    }

    default:
      throw new ApiError('VALIDATION_FAILED', 400, `Command table tidak dikenal: ${cmd.type}`);
  }
}
