import {
  posDb,
  setMeta,
  type LocalShift,
  type LocalUser,
  type OutboxMutation,
} from '../lib/db.js';
import { signActorProofBrowser } from '../lib/crypto.js';
import {
  enqueueMutation,
  newUuid,
  pullMasterData,
  retryRejectedMutation,
} from '../lib/sync.js';
import type { PosNotifyInput } from '../components/PosToast.js';
import type { PosScreen } from '../components/PosTopBar.js';
import type { ShiftCloseHandover } from '../screens/K8CloseShift.js';

export interface PosShiftDeviceActionsParams {
  activeUser: LocalUser | null;
  activeShift: LocalShift | null;
  outbox: OutboxMutation[];
  deviceToken: string;
  simulateOffline: boolean;
  setDeviceToken: (token: string) => void;
  setActiveShift: (shift: LocalShift | null) => void;
  setActiveUser: (user: LocalUser | null) => void;
  setShiftRecoveryNotice: (notice: string | null) => void;
  setLastSyncMessage: (msg: string | null) => void;
  setScreen: (screen: PosScreen) => void;
  notify: (input: PosNotifyInput) => void;
  refreshState: () => Promise<void>;
  runSync: () => Promise<void>;
}

export function usePosShiftDeviceActions(params: PosShiftDeviceActionsParams) {
  const {
    activeUser,
    activeShift,
    outbox,
    deviceToken,
    simulateOffline,
    setDeviceToken,
    setActiveShift,
    setActiveUser,
    setShiftRecoveryNotice,
    setLastSyncMessage,
    setScreen,
    notify,
    refreshState,
    runSync,
  } = params;

  const handleOpenShift = async (openingCash: number) => {
    if (!activeUser) return;
    const shiftId = newUuid();
    const openedAt = new Date().toISOString();
    const shift: LocalShift = {
      id: shiftId,
      userId: activeUser.id,
      userName: activeUser.name,
      openedAt,
      closedAt: null,
      openingCash,
      closingCash: null,
      closeNote: null,
    };
    await posDb.shifts.put(shift);
    await enqueueMutation({
      type: 'shift.open',
      actor: activeUser,
      payload: { shiftId, openingCash },
    });
    setActiveShift(shift);
    setShiftRecoveryNotice(null);
    setScreen('K3');
    await runSync();
  };

  const handleForceDiscardDevice = async (approver: LocalUser) => {
    const pendingCount = outbox.filter((m) => m.status === 'pending').length;
    const challengeRes = await fetch('/api/v1/auth/devices/current/discard-challenge', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Device-Token': deviceToken,
      },
      body: JSON.stringify({}),
    });
    if (!challengeRes.ok) {
      const errData = (await challengeRes.json().catch(() => null)) as {
        error?: { message?: string };
      } | null;
      setLastSyncMessage(errData?.error?.message ?? 'Gagal mengambil tantangan paksa keluar perangkat');
      return;
    }
    const { deviceId, nonce } = (await challengeRes.json()) as {
      deviceId: string;
      nonce: string;
    };

    const approverProof = await signActorProofBrowser(approver.pinProofKey, {
      mutationId: deviceId,
      seq: pendingCount,
      type: 'device.discard',
      actorUserId: approver.id,
      payload: { deviceId, nonce },
    });
    const res = await fetch(`/api/v1/auth/devices/${encodeURIComponent(deviceId)}/discard`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Device-Token': deviceToken,
      },
      body: JSON.stringify({
        discardedCount: pendingCount,
        approverUserId: approver.id,
        approverProof,
        nonce,
      }),
    });
    if (!res.ok) {
      const errData = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
      setLastSyncMessage(errData?.error?.message ?? 'Gagal memaksa keluar perangkat');
      return;
    }
    await posDb.transaction('rw', posDb.outbox, posDb.shifts, posDb.orders, posDb.meta, async () => {
      await posDb.outbox.clear();
      await posDb.shifts.clear();
      await posDb.orders.clear();
      await posDb.meta.put({ key: 'deviceToken', value: '' });
      await posDb.meta.put({ key: 'activeUserId', value: null });
      await posDb.meta.put({ key: 'pullCursor', value: 0 });
      await posDb.meta.put({ key: 'lastSeq', value: 0 });
    });
    setDeviceToken('');
    setActiveShift(null);
    setActiveUser(null);
    setLastSyncMessage(`Perangkat dicabut & ${pendingCount} antrean dibuang oleh ${approver.name}.`);
    await refreshState();
  };

  const handleAddCashMovement = async (
    entry: {
      type: 'in' | 'out';
      amount: number;
      reason: string;
    },
    approver?: LocalUser
  ) => {
    if (!activeUser || !activeShift) return;
    const movementId = newUuid();
    const nextList = [
      ...(activeShift.cashMovements ?? []),
      {
        id: movementId,
        shiftId: activeShift.id,
        type: entry.type,
        amount: entry.amount,
        reason: entry.reason,
        actorUserId: activeUser.id,
        actorName: activeUser.name,
        createdAt: new Date().toISOString(),
      },
    ];
    await posDb.shifts.update(activeShift.id, { cashMovements: nextList });
    await enqueueMutation({
      type: 'shift.cashMovement',
      actor: activeUser,
      approver,
      payload: {
        action: 'add',
        movementId,
        shiftId: activeShift.id,
        movementType: entry.type,
        amount: entry.amount,
        reason: entry.reason,
      },
    });
    await refreshState();
    void runSync();
  };

  const handleDeleteCashMovement = async (movementId: string, approver?: LocalUser) => {
    if (!activeUser || !activeShift) return;
    const nextList = (activeShift.cashMovements ?? []).filter((m) => m.id !== movementId);
    await posDb.shifts.update(activeShift.id, { cashMovements: nextList });
    await enqueueMutation({
      type: 'shift.cashMovement',
      actor: activeUser,
      approver,
      payload: {
        action: 'delete',
        movementId,
        shiftId: activeShift.id,
      },
    });
    await refreshState();
    void runSync();
  };

  const handleCloseShift = async (
    closingCash: number,
    closeNote: string,
    handover: ShiftCloseHandover,
    approver?: LocalUser
  ) => {
    if (!activeUser || !activeShift) return;
    await posDb.shifts.update(activeShift.id, {
      closedAt: new Date().toISOString(),
      closingCash,
      leftInDrawer: handover.leftInDrawer,
      cashDrop: handover.cashDrop,
      closeNote: closeNote || null,
    });
    await enqueueMutation({
      type: 'shift.close',
      actor: activeUser,
      approver,
      payload: {
        shiftId: activeShift.id,
        closingCash,
        leftInDrawer: handover.leftInDrawer,
        cashDrop: handover.cashDrop,
        closeNote: closeNote || undefined,
      },
    });
    setActiveShift(null);
    setActiveUser(null);
    await setMeta('activeUserId', null);
    await refreshState();
    void runSync();
  };

  const probeCandidateDeviceToken = async (
    candidate: string
  ): Promise<{ ok: boolean; error?: string }> => {
    const isOnline = !simulateOffline && (typeof navigator === 'undefined' || navigator.onLine);
    if (!isOnline) {
      return { ok: true };
    }
    try {
      const res = await fetch('/api/v1/sync/pull?cursor=0', {
        credentials: 'include',
        headers: { 'X-Device-Token': candidate },
      });
      if (!res.ok) {
        const errBody = (await res.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        return {
          ok: false,
          error: errBody?.error?.message ?? `Kode aktivasi ditolak server (HTTP ${res.status}).`,
        };
      }
      return { ok: true };
    } catch {
      return { ok: false, error: 'Tidak dapat memverifikasi kode aktivasi ke server.' };
    }
  };

  const handleSaveDeviceToken = async (token: string) => {
    const clean = token.trim();
    if (clean) {
      // F-19: Verify candidate token BEFORE overwriting the active deviceToken & pullCursor
      const probe = await probeCandidateDeviceToken(clean);
      if (!probe.ok) {
        setLastSyncMessage(
          `Kode aktivasi baru ditolak (kode lama tetap dipertahankan): ${probe.error ?? 'tidak valid'}`
        );
        return;
      }
      setDeviceToken(clean);
      await setMeta('deviceToken', clean);
      await setMeta('pullCursor', 0);
      const pullRes = await pullMasterData();
      await refreshState();
      setLastSyncMessage(
        pullRes.error
          ? `Kode aktivasi kasir tersimpan, tetapi sinkronisasi gagal: ${pullRes.error}`
          : 'Perangkat terhubung dan data staf/menu terbaru telah ditarik.'
      );
    } else {
      setDeviceToken('');
      await setMeta('deviceToken', '');
      await setMeta('pullCursor', 0);
      setLastSyncMessage('Kode aktivasi kasir dikosongkan.');
    }
  };

  const handlePairDeviceFromLogin = async (
    token: string
  ): Promise<{ ok: boolean; error?: string }> => {
    const clean = token.trim();
    if (!clean) {
      return { ok: false, error: 'Masukkan Kode Aktivasi Kasir dari Panel Pengelola terlebih dahulu.' };
    }
    // F-19: Validate candidate token before overwriting persisted deviceToken/pullCursor
    const probe = await probeCandidateDeviceToken(clean);
    if (!probe.ok) {
      return { ok: false, error: probe.error ?? 'Kode aktivasi kasir tidak valid.' };
    }
    setDeviceToken(clean);
    await setMeta('deviceToken', clean);
    await setMeta('pullCursor', 0);
    const pullRes = await pullMasterData();
    await refreshState();
    if (pullRes.error) {
      return { ok: false, error: pullRes.error };
    }
    return { ok: true };
  };

  const handleRetryMutation = async (mutationId: string, approver?: LocalUser) => {
    if (!activeUser) return;
    await retryRejectedMutation(mutationId, activeUser, approver);
    await runSync();
  };

  const handleClearRejected = async () => {
    const rejectedIds = outbox.filter((m) => m.status === 'rejected').map((m) => m.mutationId);
    if (rejectedIds.length === 0) return;
    await posDb.outbox.bulkDelete(rejectedIds);
    setLastSyncMessage(`${rejectedIds.length} catatan gagal telah dibersihkan dari daftar.`);
    notify({
      tone: 'success',
      message: `${rejectedIds.length} catatan gagal telah dibersihkan.`,
    });
    await refreshState();
  };

  return {
    handleOpenShift,
    handleForceDiscardDevice,
    handleAddCashMovement,
    handleDeleteCashMovement,
    handleCloseShift,
    handleSaveDeviceToken,
    handlePairDeviceFromLogin,
    handleRetryMutation,
    handleClearRejected,
  };
}
