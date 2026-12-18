import { signActorProofBrowser } from './crypto.js';
import { getMeta, posDb, setMeta, type LocalUser, type OutboxMutation } from './db.js';

export function formatRp(amount: number): string {
  const neg = amount < 0;
  const abs = Math.abs(Math.round(amount));
  const formatted = abs.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${neg ? '-Rp ' : 'Rp '}${formatted}`;
}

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
  error?: string;
}

export async function enqueueMutation(params: {
  type: string;
  actor: LocalUser;
  payload: Record<string, unknown>;
  retryOf?: string;
}): Promise<OutboxMutation> {
  const prevSeq = await getMeta<number>('lastSeq', 0);
  const seq = prevSeq + 1;
  await setMeta('lastSeq', seq);

  const mutationId = newUuid();
  const occurredAt = new Date().toISOString();
  const skewAtCreationMs = await getMeta<number>('skewMs', 0);

  const actorProof = await signActorProofBrowser(params.actor.pinProofKey, {
    mutationId,
    seq,
    type: params.type,
    actorUserId: params.actor.id,
  });

  const entry: OutboxMutation = {
    mutationId,
    seq,
    type: params.type,
    actorUserId: params.actor.id,
    actorName: params.actor.name,
    actorProof,
    occurredAt,
    skewAtCreationMs,
    ...(params.retryOf ? { retryOf: params.retryOf } : {}),
    payload: params.payload,
    status: 'pending',
    createdAt: occurredAt,
  };

  await posDb.outbox.put(entry);
  return entry;
}

export async function flushOutbox(): Promise<SyncRunSummary> {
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
      error: 'Perangkat belum dipasangkan (token perangkat kosong). Transaksi tetap aman di IndexedDB.',
    };
  }

  const batch = pending.slice(0, 100);
  try {
    const res = await fetch('/api/v1/sync/push', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Device-Token': deviceToken,
        'X-Device-Time': new Date().toISOString(),
      },
      body: JSON.stringify({
        commands: batch.map((m) => ({
          mutationId: m.mutationId,
          seq: m.seq,
          type: m.type,
          actorUserId: m.actorUserId,
          actorProof: m.actorProof,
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
    for (const item of data.results) {
      if (item.status === 'applied' || item.status === 'duplicate') applied += 1;
      if (item.status === 'rejected') rejected += 1;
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
  actor: LocalUser
): Promise<OutboxMutation | null> {
  const original = await posDb.outbox.get(failedMutationId);
  if (!original || original.status !== 'rejected') return null;

  return enqueueMutation({
    type: original.type,
    actor,
    payload: original.payload,
    retryOf: original.mutationId,
  });
}

export async function pullMasterData(): Promise<{ updatedMenus: number; error?: string }> {
  const simulateOffline = await getMeta<boolean>('simulateOffline', false);
  const deviceToken = await getMeta<string>('deviceToken', '');
  if (simulateOffline || !deviceToken) return { updatedMenus: 0 };

  const cursor = await getMeta<number>('pullCursor', 0);
  try {
    const res = await fetch(`/api/v1/sync/pull?cursor=${cursor}`, {
      headers: { 'X-Device-Token': deviceToken },
    });
    if (!res.ok) return { updatedMenus: 0, error: `HTTP ${res.status}` };
    const data = (await res.json()) as {
      nextCursor: number;
      changes: {
        menuItems: Array<{
          id: string;
          category: string;
          name: string;
          price: number;
          taxCategory: 'fnb' | 'hiburan' | 'hiburan_khusus';
          active: boolean;
        }>;
      };
    };

    if (data.changes.menuItems.length > 0) {
      await posDb.menuItems.bulkPut(data.changes.menuItems);
    }
    await setMeta('pullCursor', data.nextCursor);
    return { updatedMenus: data.changes.menuItems.length };
  } catch {
    return { updatedMenus: 0, error: 'Gagal menarik master data (offline)' };
  }
}
