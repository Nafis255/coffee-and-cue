import { formatRp } from '@coffee-and-cue/shared';
import {
  hashPinVerifierBrowser,
  signActorProofBrowser,
  verifyPinVerifierBrowser,
} from './crypto.js';
import {
  getMeta,
  posDb,
  pruneLocalPosDatabase,
  saveOutletSettingsPatch,
  setMeta,
  type LocalOrder,
  type LocalPlayTable,
  type LocalRatePlan,
  type LocalTableSession,
  type LocalUser,
  type OutboxMutation,
} from './db.js';

const IS_DEMO_MODE =
  import.meta.env.VITE_DEMO_MODE === 'true' ||
  (import.meta.env.DEV && import.meta.env.VITE_DEMO_MODE !== 'false');

const PRUNE_INTERVAL_MS = 30 * 60 * 1000;
let lastPruneCheckAtMs = 0;

export { formatRp };

export function newUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export interface SyncRunSummary {
  pushed: number;
  applied: number;
  rejected: number;
  offline: boolean;
  clockWarning?: { skewMs: number; message: string };
  rejectedErrors?: Array<{ type: string; code: string; message: string }>;
  error?: string;
}

let enqueueQueue: Promise<unknown> = Promise.resolve();

function runSerializedEnqueue<T>(task: () => Promise<T>): Promise<T> {
  const next = enqueueQueue.then(task, task);
  enqueueQueue = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

export async function enqueueMutation(params: {
  type: string;
  actor: LocalUser;
  approver?: LocalUser;
  payload: Record<string, unknown>;
  retryOf?: string;
}): Promise<OutboxMutation> {
  return runSerializedEnqueue(async () => {
    // Allocate monotonic seq atomically inside a Dexie rw transaction so rapid concurrent taps never collide
    const { seq, skewAtCreationMs } = await posDb.transaction('rw', posDb.meta, async () => {
      const seqRow = await posDb.meta.get('lastSeq');
      const prevSeq = typeof seqRow?.value === 'number' && Number.isFinite(seqRow.value) ? seqRow.value : 0;
      const allocatedSeq = prevSeq + 1;
      await posDb.meta.put({ key: 'lastSeq', value: allocatedSeq });
      const skewRow = await posDb.meta.get('skewMs');
      const skewVal = typeof skewRow?.value === 'number' && Number.isFinite(skewRow.value) ? skewRow.value : 0;
      return { seq: allocatedSeq, skewAtCreationMs: skewVal };
    });

    const mutationId = newUuid();
    const occurredAt = new Date().toISOString();

    const actorProof = await signActorProofBrowser(params.actor.pinProofKey, {
      mutationId,
      seq,
      type: params.type,
      actorUserId: params.actor.id,
      occurredAt,
      payload: params.payload,
    });

    let approverUserId: string | undefined;
    let approverProof: string | undefined;
    if (params.approver) {
      approverUserId = params.approver.id;
      approverProof = await signActorProofBrowser(params.approver.pinProofKey, {
        mutationId,
        seq,
        type: params.type,
        actorUserId: params.approver.id,
        occurredAt,
        payload: params.payload,
      });
    }

    const entry: OutboxMutation = {
      mutationId,
      seq,
      type: params.type,
      actorUserId: params.actor.id,
      actorName: params.actor.name,
      actorProof,
      ...(approverUserId ? { approverUserId } : {}),
      ...(approverProof ? { approverProof } : {}),
      occurredAt,
      skewAtCreationMs,
      ...(params.retryOf ? { retryOf: params.retryOf } : {}),
      payload: params.payload,
      status: 'pending',
      createdAt: occurredAt,
    };

    await posDb.outbox.put(entry);
    return entry;
  });
}

let inFlightFlush: Promise<SyncRunSummary> | null = null;

export function flushOutbox(): Promise<SyncRunSummary> {
  if (inFlightFlush) return inFlightFlush;
  inFlightFlush = flushOutboxInternal().finally(() => {
    inFlightFlush = null;
  });
  return inFlightFlush;
}

async function flushOutboxInternal(): Promise<SyncRunSummary> {
  const simulateOffline = await getMeta<boolean>('simulateOffline', false);
  if (simulateOffline || (typeof navigator !== 'undefined' && !navigator.onLine)) {
    return { pushed: 0, applied: 0, rejected: 0, offline: true };
  }

  const pending = await posDb.outbox.where('status').equals('pending').sortBy('seq');
  if (pending.length === 0) {
    return { pushed: 0, applied: 0, rejected: 0, offline: false };
  }

  const deviceToken = await getMeta<string>('deviceToken', '');
  if (!deviceToken) {
    return {
      pushed: 0,
      applied: 0,
      rejected: 0,
      offline: false,
      error: 'Perangkat belum diaktifkan (Kode Aktivasi Kasir kosong). Transaksi tetap aman tersimpan di perangkat ini.',
    };
  }

  const batch = pending.slice(0, 100);
  try {
    const res = await fetch('/api/v1/sync/push', {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        'X-Device-Token': deviceToken,
        'X-Device-Time': new Date().toISOString(),
      },
      body: JSON.stringify({
        pendingCount: pending.length,
        commands: batch.map((m) => ({
          mutationId: m.mutationId,
          seq: m.seq,
          type: m.type,
          actorUserId: m.actorUserId,
          actorProof: m.actorProof,
          ...(m.approverUserId ? { approverUserId: m.approverUserId } : {}),
          ...(m.approverProof ? { approverProof: m.approverProof } : {}),
          occurredAt: m.occurredAt,
          skewAtCreationMs: m.skewAtCreationMs,
          ...(m.retryOf ? { retryOf: m.retryOf } : {}),
          payload: m.payload,
        })),
      }),
    });

    if (!res.ok) {
      const errBody = (await res.json().catch(() => null)) as {
        error?: { code?: string; message?: string };
      } | null;
      return {
        pushed: 0,
        applied: 0,
        rejected: 0,
        offline: false,
        error: errBody?.error?.message ?? `HTTP ${res.status}`,
      };
    }

    const data = (await res.json()) as {
      serverTime: string;
      clockWarning?: { skewMs: number; message: string };
      results: Array<{
        mutationId: string;
        status: 'applied' | 'duplicate' | 'rejected';
        error?: { code: string; message: string };
      }>;
    };

    const serverMs = new Date(data.serverTime).getTime();
    if (!Number.isNaN(serverMs)) {
      await setMeta('skewMs', serverMs - Date.now());
    }

    let applied = 0;
    let rejected = 0;
    const rejectedErrors: Array<{ type: string; code: string; message: string }> = [];
    const batchById = new Map(batch.map((m) => [m.mutationId, m]));
    for (const item of data.results) {
      if (item.status === 'applied' || item.status === 'duplicate') applied += 1;
      if (item.status === 'rejected') {
        rejected += 1;
        const mut = batchById.get(item.mutationId);
        rejectedErrors.push({
          type: mut?.type ?? 'unknown',
          code: item.error?.code ?? 'REJECTED',
          message: item.error?.message ?? 'Aktivitas ditolak oleh server.',
        });
      }
      await posDb.outbox.update(item.mutationId, {
        status: item.status,
        errorCode: item.error?.code,
        errorMessage: item.error?.message,
      });
    }

    return {
      pushed: batch.length,
      applied,
      rejected,
      offline: false,
      ...(rejectedErrors.length > 0 ? { rejectedErrors } : {}),
      ...(data.clockWarning ? { clockWarning: data.clockWarning } : {}),
    };
  } catch {
    return {
      pushed: 0,
      applied: 0,
      rejected: 0,
      offline: true,
      error: 'Server tidak terjangkau. Antrean tersimpan aman di perangkat.',
    };
  }
}

export async function retryRejectedMutation(
  failedMutationId: string,
  actor: LocalUser,
  approver?: LocalUser
): Promise<OutboxMutation | null> {
  const original = await posDb.outbox.get(failedMutationId);
  if (!original || original.status !== 'rejected') return null;

  const retried = await enqueueMutation({
    type: original.type,
    actor,
    approver,
    payload: original.payload,
    retryOf: original.mutationId,
  });
  await posDb.outbox.delete(original.mutationId);
  return retried;
}

export type VerifyPinResult =
  | { ok: true; user: LocalUser }
  | { ok: false; message: string; serverRejected?: boolean };

/**
 * Verifies a staff PIN against /api/v1/auth/pin when online (refreshing pinProofKey
 * and caching a salted SHA-256 verifier for offline login), with seamless offline fallback.
 */
export async function verifyStaffPin(
  user: LocalUser,
  candidatePin: string,
  options?: { mode?: 'login' | 'approve' }
): Promise<VerifyPinResult> {
  const mode = options?.mode ?? 'login';
  const simulateOffline = await getMeta<boolean>('simulateOffline', false);
  const isOnline = !simulateOffline && (typeof navigator === 'undefined' || navigator.onLine);

  if (isOnline) {
    try {
      const deviceToken = await getMeta<string>('deviceToken', '');
      const res = await fetch('/api/v1/auth/pin', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          ...(deviceToken ? { 'X-Device-Token': deviceToken } : {}),
        },
        body: JSON.stringify({ userId: user.id, pin: candidatePin }),
      });

      if (res.ok) {
        const data = (await res.json()) as {
          user: {
            id: string;
            name: string;
            role: LocalUser['role'];
            pinProofKey?: string | null;
            pinProofSalt?: string | null;
          };
        };
        const resolvedRole = data.user.role || user.role;
        const isPrivilegedRole = resolvedRole === 'owner' || resolvedRole === 'manager';
        const salt = data.user.pinProofSalt ?? user.pinProofSalt ?? null;
        const proofKey = data.user.pinProofKey ?? user.pinProofKey;
        const shouldPersistSecrets = mode === 'login' && !isPrivilegedRole;

        const verifier =
          shouldPersistSecrets && salt
            ? await hashPinVerifierBrowser(salt, candidatePin)
            : undefined;

        const storedUser: LocalUser = {
          ...user,
          name: data.user.name || user.name,
          role: resolvedRole,
          pin: IS_DEMO_MODE && user.pin && user.pin === candidatePin ? user.pin : '',
          pinProofKey: shouldPersistSecrets ? proofKey : '',
          pinProofSalt: salt,
          pinVerifier: shouldPersistSecrets ? verifier : undefined,
          active: true,
        };
        await posDb.users.put(storedUser);

        // Return ephemeral in-memory proofKey for the active session or single approval
        return {
          ok: true,
          user: {
            ...storedUser,
            pinProofKey: proofKey,
          },
        };
      }

      if (res.status === 401 || res.status === 403 || res.status === 429) {
        const errBody = (await res.json().catch(() => null)) as {
          error?: { code?: string; message?: string };
        } | null;
        if (res.status === 403 && errBody?.error?.code === 'USER_INACTIVE') {
          await posDb.users.update(user.id, {
            active: false,
            pinProofKey: '',
            pinVerifier: undefined,
          });
        }
        return {
          ok: false,
          message: errBody?.error?.message ?? 'PIN tidak valid.',
          serverRejected: true,
        };
      }
    } catch {
      // Network unreachable: continue to offline verification path below
    }
  }

  const isPrivilegedOffline = user.role === 'owner' || user.role === 'manager';
  if (isPrivilegedOffline && !IS_DEMO_MODE) {
    return {
      ok: false,
      message:
        'Verifikasi PIN manajer atau pemilik memerlukan koneksi online ke server untuk keamanan.',
    };
  }

  if (user.pinVerifier && user.pinProofSalt) {
    const validOffline = await verifyPinVerifierBrowser(
      user.pinProofSalt,
      candidatePin,
      user.pinVerifier
    );
    if (validOffline) {
      return { ok: true, user };
    }
    return { ok: false, message: 'PIN tidak sesuai.' };
  }

  if (IS_DEMO_MODE && user.pin) {
    if (candidatePin === user.pin) {
      return { ok: true, user };
    }
    return { ok: false, message: 'PIN tidak sesuai.' };
  }

  return {
    ok: false,
    message:
      'Staf baru atau PIN yang baru direset memerlukan 1x login saat online untuk aktivasi offline di perangkat ini.',
  };
}

export async function pullMasterData(): Promise<{
  updatedMenus: number;
  orphanShiftCleared?: boolean;
  error?: string;
}> {
  const simulateOffline = await getMeta<boolean>('simulateOffline', false);
  const deviceToken = await getMeta<string>('deviceToken', '');
  if (simulateOffline || !deviceToken || (typeof navigator !== 'undefined' && !navigator.onLine)) {
    return { updatedMenus: 0 };
  }

  let cursor = await getMeta<number>('pullCursor', 0);
  let totalUpdatedMenus = 0;

  try {
    let pages = 0;
    let hasMore = true;
    let hasActiveShiftField = false;
    type PullActiveShift = {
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
    };
    let lastActiveShift: PullActiveShift | null = null;
    let lastActiveSessions: Array<{
      id: string;
      orderId: string;
      tableId: string;
      startedAt: string;
      endedAt: string | null;
      plannedMinutes?: number | null;
      amount: number;
      rateBreakdown?: Array<{ label?: string; planName?: string; minutes?: number; amount?: number }>;
    }> = [];
    let lastOpenOrders: Array<{
      id: string;
      shiftId: string;
      type: LocalOrder['type'];
      dineInTable: string | null;
      status: 'open' | 'paid' | 'void';
      subtotal: number;
      discount: number;
      discountReason: string | null;
      service: number;
      tax: number;
      total: number;
      taxBreakdown?: LocalOrder['taxBreakdown'];
      receiptToken: string;
      createdAt: string;
      paidAt: string | null;
      voidReason: string | null;
      items?: Array<{
        id: string;
        menuItemId: string;
        nameSnapshot: string;
        taxCategory: 'fnb' | 'hiburan' | 'hiburan_khusus';
        qty: number;
        unitPrice: number;
        status: 'active' | 'void';
        voidReason: string | null;
      }>;
      sessions?: Array<{
        id: string;
        tableId: string;
        orderId: string;
        startedAt: string;
        endedAt: string | null;
        plannedMinutes?: number | null;
        amount: number;
        rateBreakdown?: Array<{
          label?: string;
          planName?: string;
          minutes?: number;
          amount?: number;
          note?: string;
          fromSessionId?: string;
        }>;
      }>;
    }> = [];

    let lastMenuStockStatus: Record<string, 'low' | 'out'> | undefined;
    let lastActiveSessionOrders: typeof lastOpenOrders = [];
    let lastDeviceLastSeq: number | undefined;

    while (hasMore && pages < 10) {
      pages += 1;
      const res = await fetch(`/api/v1/sync/pull?cursor=${cursor}`, {
        credentials: 'include',
        headers: { 'X-Device-Token': deviceToken },
      });
      if (!res.ok) {
        return {
          updatedMenus: totalUpdatedMenus,
          error:
            res.status === 401
              ? 'Kode aktivasi kasir tidak dikenali atau sudah dicabut.'
              : `Gagal terhubung ke server (kode ${res.status}).`,
        };
      }
      const data = (await res.json()) as {
        nextCursor: number;
        hasMore?: boolean;
        deviceLastSeq?: number;
        activeShift?: PullActiveShift | null;
        menuStockStatus?: Record<string, 'low' | 'out'>;
        changes: {
          menuItems: Array<{
            id: string;
            category: string;
            name: string;
            price: number;
            taxCategory: 'fnb' | 'hiburan' | 'hiburan_khusus';
            imageUrl?: string | null;
            active: boolean;
            version?: number;
            deletedAt?: string | null;
          }>;
          playTables?: Array<{
            id: string;
            code: string;
            type: 'regular' | 'vip';
            taxCategory: 'fnb' | 'hiburan' | 'hiburan_khusus';
            active: boolean;
            deletedAt?: string | null;
          }>;
          ratePlans?: Array<{
            id: string;
            name: string;
            tableType: 'regular' | 'vip';
            dayType: 'weekday' | 'weekend' | 'all';
            startTime: string;
            endTime: string;
            pricePerHour: number;
            deletedAt?: string | null;
          }>;
          users?: Array<{
            id: string;
            name: string;
            role: LocalUser['role'];
            pinProofSalt?: string | null;
            version?: number;
            active: boolean;
            deactivatedAt?: string | null;
          }>;
          settings?: Array<{
            key: string;
            value: unknown;
          }>;
        };
        activeSessions?: typeof lastActiveSessions;
        openOrders?: typeof lastOpenOrders;
        activeSessionOrders?: typeof lastOpenOrders;
      };

      if (data.menuStockStatus) {
        lastMenuStockStatus = data.menuStockStatus;
      }
      if (typeof data.deviceLastSeq === 'number' && Number.isFinite(data.deviceLastSeq)) {
        lastDeviceLastSeq = data.deviceLastSeq;
      }

      if (data.changes.menuItems.length > 0) {
        totalUpdatedMenus += data.changes.menuItems.length;
        const existingById = new Map((await posDb.menuItems.toArray()).map((m) => [m.id, m]));
        await posDb.menuItems.bulkPut(
          data.changes.menuItems.map((m) => {
            const prev = existingById.get(m.id);
            const prevImg = prev?.image?.startsWith('/images/')
              ? prev.image.replace(/\.jpg$/i, '.webp')
              : prev?.image;
            // Allow explicit Admin photo removal (imageUrl === null on version > 1) to clear POS image,
            // while preserving default local studio photos for untouched initial seed rows (version <= 1).
            const resolvedImg = m.imageUrl
              ? m.imageUrl.startsWith('/images/')
                ? m.imageUrl.replace(/\.jpg$/i, '.webp')
                : m.imageUrl
              : (m.version ?? 0) <= 1 && prevImg?.startsWith('/images/')
                ? prevImg
                : undefined;
            return {
              id: m.id,
              category: m.category,
              name: m.name,
              price: m.price,
              taxCategory: m.taxCategory,
              active: m.deletedAt ? false : m.active,
              image: resolvedImg,
              stockStatus: data.menuStockStatus?.[m.id] ?? prev?.stockStatus ?? 'ok',
            };
          })
        );
      }
      if (data.changes.playTables && data.changes.playTables.length > 0) {
        const tableRows: LocalPlayTable[] = data.changes.playTables.map((t) => ({
          id: t.id,
          code: t.code,
          type: t.type,
          taxCategory: t.taxCategory,
          active: t.deletedAt ? false : t.active,
        }));
        await posDb.playTables.bulkPut(tableRows);
      }
      if (data.changes.ratePlans && data.changes.ratePlans.length > 0) {
        for (const rp of data.changes.ratePlans) {
          if (rp.deletedAt) {
            await posDb.ratePlans.delete(rp.id);
          } else {
            const row: LocalRatePlan = {
              id: rp.id,
              name: rp.name,
              tableType: rp.tableType,
              dayType: rp.dayType,
              startTime: rp.startTime,
              endTime: rp.endTime,
              pricePerHour: rp.pricePerHour,
            };
            await posDb.ratePlans.put(row);
          }
        }
      }
      if (data.changes.users && data.changes.users.length > 0) {
        const existingUsers = new Map((await posDb.users.toArray()).map((u) => [u.id, u]));
        for (const u of data.changes.users) {
          const prev = existingUsers.get(u.id);
          const saltChanged = Boolean(
            prev?.pinProofSalt && u.pinProofSalt && prev.pinProofSalt !== u.pinProofSalt
          );
          const isPrivileged = u.role === 'owner' || u.role === 'manager';
          const clearCachedSecrets = saltChanged || (isPrivileged && !IS_DEMO_MODE);
          await posDb.users.put({
            id: u.id,
            name: u.name,
            role: u.role,
            pin: clearCachedSecrets ? '' : (prev?.pin ?? ''),
            pinProofKey: clearCachedSecrets ? '' : (prev?.pinProofKey ?? ''),
            pinProofSalt: u.pinProofSalt ?? prev?.pinProofSalt ?? null,
            pinVerifier: clearCachedSecrets ? undefined : prev?.pinVerifier,
            version: u.version ?? prev?.version,
            active: u.deactivatedAt ? false : u.active,
          });
        }
      }
      if (data.changes.settings && data.changes.settings.length > 0) {
        await saveOutletSettingsPatch(data.changes.settings);
      }

      lastActiveSessions = data.activeSessions ?? [];
      lastOpenOrders = data.openOrders ?? [];
      lastActiveSessionOrders = data.activeSessionOrders ?? [];
      if ('activeShift' in data) {
        hasActiveShiftField = true;
        lastActiveShift = data.activeShift ?? null;
      }

      const nextCursor = data.nextCursor;
      await setMeta('pullCursor', nextCursor);
      hasMore = Boolean(data.hasMore) && nextCursor > cursor;
      cursor = nextCursor;
    }

    if (lastDeviceLastSeq !== undefined && lastDeviceLastSeq > 0) {
      await runSerializedEnqueue(async () => {
        await posDb.transaction('rw', posDb.meta, async () => {
          const seqRow = await posDb.meta.get('lastSeq');
          const localSeq =
            typeof seqRow?.value === 'number' && Number.isFinite(seqRow.value) ? seqRow.value : 0;
          if (lastDeviceLastSeq! > localSeq) {
            await posDb.meta.put({ key: 'lastSeq', value: lastDeviceLastSeq! });
          }
        });
      });
    }

    // Reconcile server live running sessions, open orders & active shift without overwriting pending/rejected local edits
    const [pendingMutations, rejectedMutations] = await Promise.all([
      posDb.outbox.where('status').equals('pending').toArray(),
      posDb.outbox.where('status').equals('rejected').toArray(),
    ]);
    const pendingOrderIds = new Set<string>();
    const pendingShiftIds = new Set<string>();
    for (const m of [...pendingMutations, ...rejectedMutations]) {
      const p = m.payload as {
        orderId?: string;
        sourceOrderId?: string;
        newOrderId?: string;
        targetOrderId?: string;
        shiftId?: string;
      };
      if (p?.orderId) pendingOrderIds.add(p.orderId);
      if (p?.sourceOrderId) pendingOrderIds.add(p.sourceOrderId);
      if (p?.newOrderId) pendingOrderIds.add(p.newOrderId);
      if (p?.targetOrderId) pendingOrderIds.add(p.targetOrderId);
      if (p?.shiftId) pendingShiftIds.add(p.shiftId);
    }

    let orphanShiftCleared = false;
    if (hasActiveShiftField) {
      const allLocalShifts = await posDb.shifts.toArray();
      const localOpenShifts = allLocalShifts.filter((s) => s.closedAt === null);

      if (lastActiveShift) {
        const existingShift = allLocalShifts.find((s) => s.id === lastActiveShift.id);
        const keepLocalMovements = pendingShiftIds.has(lastActiveShift.id);
        const mappedMovements = lastActiveShift.cashMovements.map((m) => ({
          id: m.id,
          shiftId: lastActiveShift.id,
          type: m.type,
          amount: m.amount,
          reason: m.note,
          actorUserId: m.userId,
          actorName: m.userName,
          createdAt: m.createdAt,
        }));
        await posDb.shifts.put({
          id: lastActiveShift.id,
          userId: lastActiveShift.userId,
          userName: lastActiveShift.userName,
          openedAt: lastActiveShift.openedAt,
          closedAt: null,
          openingCash: lastActiveShift.openingCash,
          closingCash: null,
          closeNote: null,
          cashMovements: keepLocalMovements
            ? (existingShift?.cashMovements ?? mappedMovements)
            : mappedMovements,
        });

        for (const stale of localOpenShifts) {
          if (stale.id === lastActiveShift.id || pendingShiftIds.has(stale.id)) continue;
          const hasOrders = (await posDb.orders.where('shiftId').equals(stale.id).count()) > 0;
          if (hasOrders) {
            await posDb.shifts.update(stale.id, { closedAt: new Date().toISOString() });
          } else {
            await posDb.shifts.delete(stale.id);
          }
          orphanShiftCleared = true;
        }
      } else {
        for (const stale of localOpenShifts) {
          if (pendingShiftIds.has(stale.id)) continue;
          const hasPaidOrders =
            (await posDb.orders
              .where('shiftId')
              .equals(stale.id)
              .filter((o) => o.status === 'paid')
              .count()) > 0;
          if (hasPaidOrders) {
            await posDb.shifts.update(stale.id, { closedAt: new Date().toISOString() });
          } else {
            await posDb.shifts.delete(stale.id);
          }
          orphanShiftCleared = true;
        }
      }
    }

    const tablesById = new Map((await posDb.playTables.toArray()).map((t) => [t.id, t]));
    const sessionsByOrderId = new Map<string, LocalTableSession[]>();
    for (const s of lastActiveSessions) {
      const tbl = tablesById.get(s.tableId);
      const list = sessionsByOrderId.get(s.orderId) ?? [];
      list.push({
        id: s.id,
        tableId: s.tableId,
        tableCode: tbl?.code ?? s.tableId.slice(0, 6),
        taxCategory: tbl?.taxCategory ?? 'hiburan',
        startedAt: s.startedAt,
        endedAt: s.endedAt,
        plannedMinutes: s.plannedMinutes ?? null,
        amount: s.amount,
        rateBreakdown: (s.rateBreakdown ?? []).map((rb) => {
          const rec = rb as {
            label?: string;
            planName?: string;
            minutes?: number;
            amount?: number;
            note?: string;
            fromSessionId?: string;
          };
          return {
            label: rec.label ?? rec.planName ?? (rec.note === 'transferred_prepaid' ? 'Pindah Meja Paket' : 'Tarif'),
            minutes: rec.minutes ?? 0,
            amount: rec.amount ?? 0,
            ...(rec.note ? { note: rec.note } : {}),
            ...(rec.fromSessionId ? { fromSessionId: rec.fromSessionId } : {}),
          };
        }),
      });
      sessionsByOrderId.set(s.orderId, list);
    }

    const serverOpenIds = new Set<string>();
    for (const ord of lastOpenOrders) {
      serverOpenIds.add(ord.id);
      if (pendingOrderIds.has(ord.id)) continue;
      const existing = await posDb.orders.get(ord.id);
      const serverSessions: LocalOrder['sessions'] | undefined = Array.isArray(ord.sessions)
        ? ord.sessions.map((s) => {
            const tbl = tablesById.get(s.tableId);
            return {
              id: s.id,
              tableId: s.tableId,
              tableCode: tbl?.code ?? s.tableId.slice(0, 6),
              taxCategory: tbl?.taxCategory ?? 'hiburan',
              startedAt: s.startedAt,
              endedAt: s.endedAt,
              plannedMinutes: s.plannedMinutes ?? null,
              amount: s.amount,
              rateBreakdown: (s.rateBreakdown ?? []).map((rb) => ({
                label:
                  rb.label ??
                  rb.planName ??
                  (rb.note === 'transferred_prepaid' ? 'Pindah Meja Paket' : 'Tarif'),
                minutes: rb.minutes ?? 0,
                amount: rb.amount ?? 0,
                ...(rb.note ? { note: rb.note } : {}),
                ...(rb.fromSessionId ? { fromSessionId: rb.fromSessionId } : {}),
              })),
            };
          })
        : undefined;
      const liveSessions = serverSessions ?? sessionsByOrderId.get(ord.id);
      const serverItems: LocalOrder['items'] | undefined = Array.isArray(ord.items)
        ? ord.items.map((it) => ({
            id: it.id,
            menuItemId: it.menuItemId,
            name: it.nameSnapshot,
            qty: it.qty,
            unitPrice: it.unitPrice,
            taxCategory: it.taxCategory,
            status: it.status,
            ...(it.voidReason ? { voidReason: it.voidReason } : {}),
          }))
        : undefined;

      if (!existing) {
        await posDb.orders.put({
          id: ord.id,
          shiftId: ord.shiftId,
          type: ord.type,
          dineInTable: ord.dineInTable,
          status: ord.status,
          items: serverItems ?? [],
          ...(liveSessions && liveSessions.length > 0 ? { sessions: liveSessions } : {}),
          subtotal: ord.subtotal,
          discount: ord.discount,
          discountReason: ord.discountReason,
          service: ord.service,
          tax: ord.tax,
          total: ord.total,
          taxBreakdown: Array.isArray(ord.taxBreakdown) ? ord.taxBreakdown : [],
          payments: [],
          receiptToken: ord.receiptToken,
          createdAt: ord.createdAt,
          paidAt: ord.paidAt,
          voidReason: ord.voidReason,
        });
      } else {
        // When server returns authoritative ord.sessions (including ended sessions), replace local sessions
        // so tables ended/moved on another device immediately clear on this tablet.
        const reconciledSessions =
          serverSessions !== undefined
            ? serverSessions
            : liveSessions && liveSessions.length > 0
              ? (() => {
                  const list = [...(existing.sessions ?? [])];
                  for (const ls of liveSessions) {
                    const idx = list.findIndex((x) => x.id === ls.id);
                    if (idx >= 0) list[idx] = { ...list[idx], ...ls };
                    else list.push(ls);
                  }
                  return list;
                })()
              : existing.sessions;
        await posDb.orders.put({
          ...existing,
          items: serverItems ?? existing.items,
          ...(reconciledSessions ? { sessions: reconciledSessions } : {}),
          subtotal: ord.subtotal,
          discount: ord.discount,
          discountReason: ord.discountReason,
          service: ord.service,
          tax: ord.tax,
          total: ord.total,
          taxBreakdown: Array.isArray(ord.taxBreakdown) ? ord.taxBreakdown : existing.taxBreakdown,
        });
      }
    }

    // V3-CRIT-04: Evict stale local open orders that have no pending mutations and are no longer open on server
    // (e.g. paid or voided from another POS tablet or Admin A10)
    const localOpenOrders = await posDb.orders.where('status').equals('open').toArray();
    for (const localOrd of localOpenOrders) {
      if (pendingOrderIds.has(localOrd.id)) continue;
      if (!serverOpenIds.has(localOrd.id)) {
        await posDb.orders.delete(localOrd.id);
      }
    }

    // R2-CRIT-03: Reconcile paid prepaid orders that still have active running billiard sessions
    // so other tablets see occupied prepaid tables accurately and ended/moved prepaid tables clear immediately.
    const serverActiveSessionIds = new Set(lastActiveSessions.map((s) => s.id));
    for (const ord of lastActiveSessionOrders) {
      if (serverOpenIds.has(ord.id) || pendingOrderIds.has(ord.id)) continue;
      const existing = await posDb.orders.get(ord.id);
      const serverSessions: LocalOrder['sessions'] = (ord.sessions ?? []).map((s) => {
        const tbl = tablesById.get(s.tableId);
        return {
          id: s.id,
          tableId: s.tableId,
          tableCode: tbl?.code ?? s.tableId.slice(0, 6),
          taxCategory: tbl?.taxCategory ?? 'hiburan',
          startedAt: s.startedAt,
          endedAt: s.endedAt,
          plannedMinutes: s.plannedMinutes ?? null,
          amount: s.amount,
          rateBreakdown: (s.rateBreakdown ?? []).map((rb) => ({
            label:
              rb.label ??
              rb.planName ??
              (rb.note === 'transferred_prepaid' ? 'Pindah Meja Paket' : 'Tarif'),
            minutes: rb.minutes ?? 0,
            amount: rb.amount ?? 0,
            ...(rb.note ? { note: rb.note } : {}),
            ...(rb.fromSessionId ? { fromSessionId: rb.fromSessionId } : {}),
          })),
        };
      });
      const liveSessions = serverSessions.length > 0 ? serverSessions : (sessionsByOrderId.get(ord.id) ?? []);
      const serverItems: LocalOrder['items'] = (ord.items ?? []).map((it) => ({
        id: it.id,
        menuItemId: it.menuItemId,
        name: it.nameSnapshot,
        qty: it.qty,
        unitPrice: it.unitPrice,
        taxCategory: it.taxCategory,
        status: it.status,
        ...(it.voidReason ? { voidReason: it.voidReason } : {}),
      }));
      if (!existing) {
        await posDb.orders.put({
          id: ord.id,
          shiftId: ord.shiftId,
          type: ord.type,
          dineInTable: ord.dineInTable,
          status: ord.status,
          items: serverItems,
          ...(liveSessions.length > 0 ? { sessions: liveSessions } : {}),
          subtotal: ord.subtotal,
          discount: ord.discount,
          discountReason: ord.discountReason,
          service: ord.service,
          tax: ord.tax,
          total: ord.total,
          taxBreakdown: Array.isArray(ord.taxBreakdown) ? ord.taxBreakdown : [],
          payments: [],
          receiptToken: ord.receiptToken,
          createdAt: ord.createdAt,
          paidAt: ord.paidAt,
          voidReason: ord.voidReason,
        });
      } else {
        await posDb.orders.put({
          ...existing,
          status: ord.status,
          items: serverItems.length > 0 ? serverItems : existing.items,
          sessions: liveSessions,
          subtotal: ord.subtotal,
          discount: ord.discount,
          discountReason: ord.discountReason,
          service: ord.service,
          tax: ord.tax,
          total: ord.total,
          taxBreakdown: Array.isArray(ord.taxBreakdown) ? ord.taxBreakdown : existing.taxBreakdown,
          paidAt: ord.paidAt ?? existing.paidAt,
        });
      }
    }

    // Close locally running sessions on paid orders when server reports those sessions have ended or moved
    const localPaidOrders = await posDb.orders.where('status').equals('paid').toArray();
    const endedStamp = new Date().toISOString();
    for (const localOrd of localPaidOrders) {
      if (pendingOrderIds.has(localOrd.id)) continue;
      const sessions = localOrd.sessions ?? [];
      if (!sessions.some((s) => s.endedAt === null)) continue;
      let changed = false;
      const reconciled = sessions.map((s) => {
        if (s.endedAt === null && !serverActiveSessionIds.has(s.id)) {
          changed = true;
          return { ...s, endedAt: endedStamp };
        }
        return s;
      });
      if (changed) {
        await posDb.orders.put({ ...localOrd, sessions: reconciled });
      }
    }

    if (lastMenuStockStatus) {
      const allMenus = await posDb.menuItems.toArray();
      const changedMenus = allMenus.filter(
        (m) => (m.stockStatus ?? 'ok') !== (lastMenuStockStatus?.[m.id] ?? 'ok')
      );
      if (changedMenus.length > 0) {
        await posDb.menuItems.bulkPut(
          changedMenus.map((m) => ({
            ...m,
            stockStatus: lastMenuStockStatus?.[m.id] ?? 'ok',
          }))
        );
      }
    }

    const nowMs = Date.now();
    if (nowMs - lastPruneCheckAtMs >= PRUNE_INTERVAL_MS) {
      lastPruneCheckAtMs = nowMs;
      await pruneLocalPosDatabase({ nowMs }).catch(() => {});
    }

    return { updatedMenus: totalUpdatedMenus, ...(orphanShiftCleared ? { orphanShiftCleared: true } : {}) };
  } catch {
    return { updatedMenus: totalUpdatedMenus, error: 'Gagal menarik master data (offline)' };
  }
}
