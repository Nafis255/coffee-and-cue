import { randomUUID } from 'node:crypto';
import { and, desc, eq, lte, ne } from 'drizzle-orm';
import { activityLogs, devices, syncMutations, users } from '@coffee-and-cue/db';
import { can } from '@coffee-and-cue/shared';
import { ApiError, type ErrorCode } from './errors.js';
import { verifyActorProof } from './crypto.js';
import {
  CLOCK_WARN_THRESHOLD_MS,
  extractCreatedEntityIds,
  extractReferencedEntityIds,
  MAX_CLOCK_SKEW_MS,
  MAX_DEACTIVATION_GRACE_MS,
  MAX_FUTURE_DRIFT_MS,
  MAX_OFFLINE_BACKDATE_MS,
  nextMasterVersion,
  recalculateAndPersistOrder,
  recordStockMovementsForOrder,
  withDeviceLock,
} from './sync/helpers.js';
import { applyShiftCommand } from './sync/handlers/shift-handlers.js';
import { applyOrderCommand } from './sync/handlers/order-handlers.js';
import { applyTableCommand } from './sync/handlers/table-handlers.js';
import { handleSyncPull } from './sync/pull.js';
import {
  MVP_COMMAND_TYPES,
  type AppDb,
  type CommandResultEntry,
  type IncomingSyncCommand,
  type MvpCommandType,
  type SyncPullOutput,
  type SyncPushOutput,
} from './sync/types.js';

export {
  handleSyncPull,
  lte,
  MVP_COMMAND_TYPES,
  nextMasterVersion,
  recalculateAndPersistOrder,
  recordStockMovementsForOrder,
  withDeviceLock,
  type AppDb,
  type CommandResultEntry,
  type IncomingSyncCommand,
  type MvpCommandType,
  type SyncPullOutput,
  type SyncPushOutput,
};

async function applyCommand(
  db: AppDb,
  deviceId: string,
  cmd: IncomingSyncCommand,
  actor: typeof users.$inferSelect,
  effectiveAt: Date,
  serverNow: Date
): Promise<Record<string, unknown>> {
  const ctx = { db, deviceId, cmd, actor, effectiveAt, serverNow };
  if (cmd.type === 'shift.open' || cmd.type === 'shift.cashMovement' || cmd.type === 'shift.close') {
    return applyShiftCommand(ctx);
  }
  if (
    cmd.type === 'table.start' ||
    cmd.type === 'table.extend' ||
    cmd.type === 'table.move' ||
    cmd.type === 'table.end'
  ) {
    return applyTableCommand(ctx);
  }
  return applyOrderCommand(ctx);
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

      // 1b. R2-CRIT-04: Guard against (deviceId, seq) collision from non-hydrated/stale device sequence counters
      // Return structured rejection instead of throwing PG 23505 (500 INTERNAL) and wedging the device batch.
      const [seqCollision] = await db
        .select({ mutationId: syncMutations.mutationId })
        .from(syncMutations)
        .where(and(eq(syncMutations.deviceId, params.device.id), eq(syncMutations.seq, cmd.seq)))
        .limit(1);

      if (seqCollision) {
        const errPayload = {
          code: 'VERSION_CONFLICT' as ErrorCode,
          message: `Nomor urut sinkronisasi (${cmd.seq}) sudah dipakai mutasi lain. Tarik ulang data perangkat lalu kirim ulang.`,
        };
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
