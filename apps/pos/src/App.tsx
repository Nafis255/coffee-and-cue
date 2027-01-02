import { useCallback, useEffect, useRef, useState } from 'react';
import { can } from '@coffee-and-cue/shared';
import {
  computeIdleLockState,
  DEFAULT_OUTLET_SETTINGS,
  ensureLocalSeed,
  getMeta,
  getOutletSettings,
  posDb,
  setMeta,
  type LocalMenuItem,
  type LocalOrder,
  type LocalOutletSettings,
  type LocalPlayTable,
  type LocalRatePlan,
  type LocalShift,
  type LocalUser,
  type OutboxMutation,
} from './lib/db.js';
import { flushOutbox, newUuid, pullMasterData } from './lib/sync.js';
import { usePosRealtimeEvents } from './lib/useRealtimeEvents.js';
import { usePosOrderActions } from './hooks/usePosOrderActions.js';
import { usePosTableActions } from './hooks/usePosTableActions.js';
import { usePosShiftDeviceActions } from './hooks/usePosShiftDeviceActions.js';
import { CashMovementModal } from './components/CashMovementModal.js';
import {
  PosToastContainer,
  type PosNotifyInput,
  type PosToastItem,
} from './components/PosToast.js';
import { PosTopBar, type PosScreen } from './components/PosTopBar.js';
import { K1PinLogin } from './screens/K1PinLogin.js';
import { K2OpenShift, type PreviousShiftHandover } from './screens/K2OpenShift.js';
import { K3PosHome, type K3DraftState } from './screens/K3PosHome.js';
import { K4TableMap } from './screens/K4TableMap.js';
import { K6Payment } from './screens/K6Payment.js';
import { K7OpenOrders } from './screens/K7OpenOrders.js';
import { K8CloseShift } from './screens/K8CloseShift.js';
import { K9SyncStatus } from './screens/K9SyncStatus.js';

export function App() {
  const [ready, setReady] = useState(false);
  const [users, setUsers] = useState<LocalUser[]>([]);
  const [menus, setMenus] = useState<LocalMenuItem[]>([]);
  const [playTables, setPlayTables] = useState<LocalPlayTable[]>([]);
  const [ratePlans, setRatePlans] = useState<LocalRatePlan[]>([]);
  const [orders, setOrders] = useState<LocalOrder[]>([]);
  const [outbox, setOutbox] = useState<OutboxMutation[]>([]);
  const [activeUser, setActiveUser] = useState<LocalUser | null>(null);
  const [activeShift, setActiveShift] = useState<LocalShift | null>(null);
  const [lastClosedShift, setLastClosedShift] = useState<PreviousShiftHandover | null>(null);
  const [screen, setScreen] = useState<PosScreen>('K3');
  const [editingOrderFallback, setEditingOrderFallback] = useState<LocalOrder | null>(null);
  const [payingOrderFallback, setPayingOrderFallback] = useState<LocalOrder | null>(null);
  const [paymentReturnScreen, setPaymentReturnScreen] = useState<'K3' | 'K4' | 'K7'>('K3');
  const [k3Draft, setK3Draft] = useState<K3DraftState>({
    orderType: 'dine_in',
    dineInTable: '',
    cart: [],
    discountText: '0',
    discountReason: '',
    discountMode: 'rp',
  });
  const resetK3Draft = useCallback(() => {
    setK3Draft({
      orderType: 'dine_in',
      dineInTable: '',
      cart: [],
      discountText: '0',
      discountReason: '',
      discountMode: 'rp',
    });
  }, []);
  const editingOrder = editingOrderFallback
    ? (orders.find((o) => o.id === editingOrderFallback.id) ?? editingOrderFallback)
    : null;
  const payingOrder = payingOrderFallback
    ? (orders.find((o) => o.id === payingOrderFallback.id) ?? payingOrderFallback)
    : null;
  const setEditingOrder = useCallback((order: LocalOrder | null) => {
    setEditingOrderFallback(order);
  }, []);
  const setPayingOrder = useCallback((order: LocalOrder | null) => {
    setPayingOrderFallback(order);
  }, []);
  const openPaymentFrom = useCallback((order: LocalOrder, source: 'K3' | 'K4' | 'K7') => {
    setPaymentReturnScreen(source);
    setPayingOrderFallback(order);
    setScreen('K6');
  }, []);
  const runSyncInFlightRef = useRef<Promise<void> | null>(null);
  const runSyncPendingRef = useRef(false);
  const [theme, setTheme] = useState<'night' | 'day'>('night');
  const [simulateOffline, setSimulateOffline] = useState(false);
  const [browserOnline, setBrowserOnline] = useState(
    () => (typeof navigator === 'undefined' ? true : navigator.onLine)
  );
  const [outletSettings, setOutletSettings] = useState<LocalOutletSettings>(DEFAULT_OUTLET_SETTINGS);
  const [deviceToken, setDeviceToken] = useState('');
  const [lastSyncMessage, setLastSyncMessage] = useState<string | null>(null);
  const [clockWarning, setClockWarning] = useState<string | null>(null);
  const [runningTablesCount, setRunningTablesCount] = useState(0);
  const [cashModalOpen, setCashModalOpen] = useState(false);
  const [lockNotice, setLockNotice] = useState<string | null>(null);
  const [toasts, setToasts] = useState<PosToastItem[]>([]);
  const [shiftRecoveryNotice, setShiftRecoveryNotice] = useState<string | null>(null);
  const [idleWarningSec, setIdleWarningSec] = useState<number | null>(null);
  const lastActivityRef = useRef<number>(Date.now());

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const notify = useCallback((input: PosNotifyInput) => {
    const id = newUuid();
    setToasts((prev) => [...prev.slice(-2), { ...input, id }]);
  }, []);

  const isEffectivelyOffline = simulateOffline || !browserOnline;

  const refreshState = useCallback(async () => {
    const [u, m, pt, rp, o, ob, allShifts, savedTheme, savedOffline, savedToken, savedSettings] =
      await Promise.all([
        posDb.users.toArray(),
        posDb.menuItems.toArray(),
        posDb.playTables.toArray(),
        posDb.ratePlans.toArray(),
        posDb.orders.toArray(),
        posDb.outbox.toArray(),
        posDb.shifts.toArray(),
        getMeta<'night' | 'day'>('theme', 'night'),
        getMeta<boolean>('simulateOffline', false),
        getMeta<string>('deviceToken', ''),
        getOutletSettings(),
      ]);
    const openShift = allShifts.find((s) => s.closedAt === null);
    const latestClosed = allShifts
      .filter((s): s is LocalShift & { closedAt: string } => s.closedAt !== null)
      .sort((a, b) => b.closedAt.localeCompare(a.closedAt))[0];
    setUsers(u);
    setMenus(m);
    setPlayTables(pt);
    setRatePlans(rp);
    setOrders(o);
    setOutbox(ob);
    setActiveShift(openShift ?? null);
    setLastClosedShift(
      latestClosed
        ? {
            userName: latestClosed.userName,
            closedAt: latestClosed.closedAt,
            closingCash: latestClosed.closingCash ?? 0,
            leftInDrawer: latestClosed.leftInDrawer ?? 0,
            cashDrop: latestClosed.cashDrop ?? latestClosed.closingCash ?? 0,
          }
        : null
    );
    setTheme(savedTheme);
    setSimulateOffline(savedOffline);
    setDeviceToken(savedToken);
    setOutletSettings(savedSettings);
  }, []);

  useEffect(() => {
    let mounted = true;
    (async () => {
      await ensureLocalSeed();
      if (!mounted) return;
      // Clear any legacy persisted activeUserId so page reloads always require PIN authentication
      await setMeta('activeUserId', null);
      await refreshState();
      if (mounted) setReady(true);
    })();
    return () => {
      mounted = false;
    };
  }, [refreshState]);

  const executeSyncPass = useCallback(async () => {
    const res = await flushOutbox();
    const pullRes = await pullMasterData();
    await refreshState();
    setClockWarning(res.clockWarning?.message ?? null);
    if (pullRes.orphanShiftCleared) {
      setShiftRecoveryNotice(
        'Shift lokal sebelumnya tidak ditemukan atau sudah ditutup di server. Silakan buka shift baru untuk melanjutkan transaksi.'
      );
    }
    if (res.rejectedErrors && res.rejectedErrors.length > 0) {
      const firstErr = res.rejectedErrors[0]!;
      notify({
        tone: 'error',
        durationMs: 6000,
        message: `${res.rejectedErrors.length} aktivitas gagal dikirim ke server: ${firstErr.message}`,
        action: {
          label: 'Periksa di Sinkronisasi Data',
          onClick: () => setScreen('K9'),
        },
      });
    }
    const currentOutbox = await posDb.outbox.toArray();
    const rejectedCount = currentOutbox.filter((m) => m.status === 'rejected').length;
    if (res.error) {
      setLastSyncMessage(res.error);
    } else if (res.offline) {
      setLastSyncMessage('Sedang Offline. Seluruh transaksi tersimpan aman di perangkat ini.');
    } else if (res.pushed > 0) {
      setLastSyncMessage(
        `Sinkronisasi selesai: ${res.applied} berhasil terkirim${res.rejected > 0 ? `, ${res.rejected} gagal dan perlu diperiksa` : ''}.`
      );
    } else if (rejectedCount > 0) {
      setLastSyncMessage(
        `Tidak ada antrean baru yang menunggu kirim. Masih ada ${rejectedCount} aktivitas gagal yang perlu diperiksa atau dibersihkan.`
      );
    } else {
      setLastSyncMessage('Semua data sudah terbaru dan tersinkron.');
    }
  }, [refreshState, notify]);

  const runSync = useCallback(async () => {
    if (runSyncInFlightRef.current) {
      runSyncPendingRef.current = true;
      return runSyncInFlightRef.current;
    }
    const loop = (async () => {
      try {
        do {
          runSyncPendingRef.current = false;
          await executeSyncPass();
        } while (runSyncPendingRef.current);
      } finally {
        runSyncInFlightRef.current = null;
      }
    })();
    runSyncInFlightRef.current = loop;
    return loop;
  }, [executeSyncPass]);

  // Monitor browser online/offline transitions + 15-second background auto-sync
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleOnline = () => {
      setBrowserOnline(true);
      void runSync();
    };
    const handleOffline = () => {
      setBrowserOnline(false);
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [runSync]);

  useEffect(() => {
    if (!ready || isEffectivelyOffline || !deviceToken) return;
    void runSync();
    const timer = window.setInterval(() => {
      void runSync();
    }, 15_000);

    return () => {
      window.clearInterval(timer);
    };
  }, [ready, isEffectivelyOffline, deviceToken, runSync]);

  // Shared single EventSource (< 1s sync) across POS screens without opening duplicate SSE connections
  usePosRealtimeEvents(
    ['master.changed', 'table.updated', 'order.updated'],
    runSync,
    ready && !isEffectivelyOffline && Boolean(deviceToken)
  );

  const handleLogin = async (user: LocalUser) => {
    lastActivityRef.current = Date.now();
    setLockNotice(null);
    setIdleWarningSec(null);
    setActiveUser(user);
    await refreshState();
  };

  const handleLogout = useCallback(
    async (notice?: string, preserveDraft = false) => {
      const previousUser = activeUser;
      setIdleWarningSec(null);
      setLockNotice(typeof notice === 'string' && notice.trim() ? notice : null);
      if (!preserveDraft) {
        resetK3Draft();
      }
      setActiveUser(null);
      await setMeta('activeUserId', null);
      if (previousUser && (previousUser.role === 'owner' || previousUser.role === 'manager')) {
        await posDb.users.update(previousUser.id, {
          pinProofKey: '',
          pinVerifier: undefined,
        });
      }
    },
    [activeUser]
  );

  // Always start at top when navigating between POS screens or auth/shift states
  useEffect(() => {
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, [screen, activeUser?.id, activeShift?.id]);

  // Wave 3A: Auto-lock idle POS screen back to K1 without closing shift or losing open orders
  useEffect(() => {
    if (!activeUser || outletSettings.posIdleLockMinutes <= 0) {
      setIdleWarningSec(null);
      return;
    }

    lastActivityRef.current = Date.now();
    const recordActivity = () => {
      const now = Date.now();
      if (now - lastActivityRef.current >= 1000) {
        lastActivityRef.current = now;
      }
      setIdleWarningSec((prev) => (prev !== null ? null : prev));
    };

    const events: Array<keyof WindowEventMap> = ['pointerdown', 'keydown', 'touchstart', 'wheel'];
    for (const ev of events) {
      window.addEventListener(ev, recordActivity, { passive: true });
    }

    const intervalId = window.setInterval(() => {
      const evaluation = computeIdleLockState(
        lastActivityRef.current,
        Date.now(),
        outletSettings.posIdleLockMinutes,
        15
      );
      if (evaluation.status === 'locked') {
        void handleLogout(
          `Layar kasir dikunci otomatis setelah ${outletSettings.posIdleLockMinutes} menit tanpa aktivitas.`,
          true
        );
      } else if (evaluation.status === 'warning') {
        setIdleWarningSec(evaluation.remainingSeconds);
      } else {
        setIdleWarningSec((prev) => (prev !== null ? null : prev));
      }
    }, 1000);

    return () => {
      for (const ev of events) {
        window.removeEventListener(ev, recordActivity);
      }
      window.clearInterval(intervalId);
    };
  }, [activeUser, outletSettings.posIdleLockMinutes, handleLogout]);

  const {
    handleSaveOpenOrder,
    handleCompletePayment,
    handleVoidOrder,
    handleVoidOrderItem,
    handleSplitOrder,
    handleMergeOrder,
  } = usePosOrderActions({
    activeUser,
    activeShift,
    editingOrder,
    outletSettings,
    setEditingOrder,
    setPayingOrder,
    onOpenPayment: openPaymentFrom,
    resetK3Draft,
    setScreen,
    refreshState,
    runSync,
    notify,
  });

  const { handleStartTable, handleExtendTable, handleMoveTable, handleEndTable } =
    usePosTableActions({
      activeUser,
      activeShift,
      orders,
      ratePlans,
      outletSettings,
      setPayingOrder,
      setScreen,
      refreshState,
      runSync,
    });

  const {
    handleOpenShift,
    handleForceDiscardDevice,
    handleAddCashMovement,
    handleDeleteCashMovement,
    handleCloseShift,
    handleSaveDeviceToken,
    handlePairDeviceFromLogin,
    handleRetryMutation,
    handleClearRejected,
  } = usePosShiftDeviceActions({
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
  });

  const handleToggleOffline = async () => {
    const next = !simulateOffline;
    setSimulateOffline(next);
    await setMeta('simulateOffline', next);
    if (!next) {
      void runSync();
    }
  };

  const handleToggleTheme = async () => {
    const next = theme === 'night' ? 'day' : 'night';
    setTheme(next);
    await setMeta('theme', next);
  };

  if (!ready) {
    return (
      <div className="min-h-screen bg-[#120C09] text-[#F5EFE6] flex items-center justify-center text-sm">
        Memuat Coffee &amp; Cue POS...
      </div>
    );
  }

  const activeShiftOwnerName = activeShift
    ? users.find((u) => u.id === activeShift.userId)?.name ?? activeShift.userName
    : null;

  if (!activeUser) {
    return (
      <K1PinLogin
        users={users}
        theme={theme}
        deviceToken={deviceToken}
        openShiftOwnerName={activeShiftOwnerName}
        lockNotice={lockNotice}
        onPairDevice={handlePairDeviceFromLogin}
        onLoginSuccess={handleLogin}
      />
    );
  }

  if (!activeShift) {
    const carryOverOrders = orders.filter((o) => o.status === 'open');
    const carryOverTables = orders.filter(
      (o) => o.status !== 'void' && (o.sessions ?? []).some((s) => s.endedAt === null)
    ).length;
    return (
      <K2OpenShift
        user={activeUser}
        theme={theme}
        carryOverOrdersCount={carryOverOrders.length}
        carryOverTablesCount={carryOverTables}
        lastClosedShift={lastClosedShift}
        recoveryNotice={shiftRecoveryNotice}
        onOpenShift={handleOpenShift}
        onSwitchUser={() => void handleLogout()}
      />
    );
  }

  const openOrdersCount = orders.filter((o) => o.status === 'open').length;
  const pendingSyncCount = outbox.filter((m) => m.status === 'pending').length;
  const rejectedSyncCount = outbox.filter((m) => m.status === 'rejected').length;

  return (
    <div
      className={`min-h-screen transition-colors ${
        theme === 'night' ? 'bg-pos-night text-ink-primary' : 'bg-pos-day text-ink-parchment'
      }`}
    >
      <PosTopBar
        activeScreen={screen}
        onNavigate={(next) => {
          setScreen(next);
          if (next !== 'K6') setPayingOrder(null);
        }}
        user={activeUser}
        shift={activeShift}
        shiftOwnerName={activeShiftOwnerName ?? activeShift.userName}
        openOrdersCount={openOrdersCount}
        runningTablesCount={runningTablesCount}
        pendingSyncCount={pendingSyncCount}
        rejectedSyncCount={rejectedSyncCount}
        isOffline={isEffectivelyOffline}
        onToggleOffline={handleToggleOffline}
        theme={theme}
        onToggleTheme={handleToggleTheme}
        onOpenCashMovement={() => setCashModalOpen(true)}
        onLogout={() => void handleLogout()}
      />

      {idleWarningSec !== null && (
        <div
          className={`border-b px-4 py-2 text-xs font-semibold flex items-center justify-center gap-3 ${
            theme === 'night'
              ? 'bg-amber-500/20 border-amber-500/40 text-amber-200'
              : 'bg-amber-100 border-amber-600/40 text-amber-950'
          }`}
        >
          <span>
            Layar kasir akan terkunci otomatis dalam{' '}
            <strong className="tabular-nums">{idleWarningSec}</strong> detik karena tidak ada aktivitas.
          </span>
          <button
            type="button"
            onClick={() => {
              lastActivityRef.current = Date.now();
              setIdleWarningSec(null);
            }}
            className="rounded-full bg-[#D9A66C] px-3 py-1 text-[11px] font-bold text-[#1A100A] cursor-pointer"
          >
            Tetap Masuk
          </button>
        </div>
      )}

      <main className="pb-10">
        {screen === 'K3' && (
          <K3PosHome
            key={editingOrder?.id ?? 'new'}
            menus={menus}
            users={users}
            activeUser={activeUser}
            outletSettings={outletSettings}
            theme={theme}
            editingOrder={editingOrder}
            draft={k3Draft}
            onDraftChange={setK3Draft}
            onCancelEdit={() => setEditingOrder(null)}
            onSaveOpenOrder={handleSaveOpenOrder}
          />
        )}

        {screen === 'K4' && (
          <K4TableMap
            tables={playTables}
            ratePlans={ratePlans}
            orders={orders}
            activeUser={activeUser}
            users={users}
            outletSettings={outletSettings}
            isOffline={isEffectivelyOffline}
            theme={theme}
            onRunningCountChange={setRunningTablesCount}
            onStartTable={handleStartTable}
            onExtendTable={handleExtendTable}
            onMoveTable={handleMoveTable}
            onEndTable={handleEndTable}
            onAddFnbToOrder={(order) => {
              setEditingOrder(order);
              setScreen('K3');
            }}
            onPayOrder={(order) => openPaymentFrom(order, 'K4')}
            onRefreshSync={runSync}
            onNotify={notify}
          />
        )}

        {screen === 'K6' && payingOrder && (
          <K6Payment
            order={payingOrder}
            activeUser={activeUser}
            outletSettings={outletSettings}
            theme={theme}
            isOffline={isEffectivelyOffline}
            returnLabel={
              paymentReturnScreen === 'K4'
                ? 'Kembali ke Meja Biliar'
                : paymentReturnScreen === 'K7'
                  ? 'Kembali ke Pesanan Terbuka'
                  : 'Kembali ke Menu'
            }
            onBack={() => {
              setPayingOrder(null);
              setScreen(paymentReturnScreen);
            }}
            onFinishNewOrder={() => {
              resetK3Draft();
              setPayingOrder(null);
              setScreen('K3');
            }}
            onCompletePayment={handleCompletePayment}
            onNotify={notify}
          />
        )}

        {screen === 'K7' && (
          <K7OpenOrders
            orders={orders.filter(
              (o) =>
                o.status === 'open' ||
                o.shiftId === activeShift.id ||
                o.payments.some((pm) => pm.shiftId === activeShift.id)
            )}
            activeUser={activeUser}
            users={users}
            cashierMaxDiscountBps={outletSettings.cashierMaxDiscountBps}
            isOffline={isEffectivelyOffline}
            theme={theme}
            onEditOrder={(order) => {
              setEditingOrder(order);
              setScreen('K3');
            }}
            onPayOrder={(order) => openPaymentFrom(order, 'K7')}
            onVoidOrder={handleVoidOrder}
            onVoidOrderItem={handleVoidOrderItem}
            onSplitOrder={handleSplitOrder}
            onMergeOrder={handleMergeOrder}
            onNotify={notify}
          />
        )}

        {screen === 'K8' && (
          <K8CloseShift
            shift={activeShift}
            activeUser={activeUser}
            users={users}
            shiftOwnerName={activeShiftOwnerName ?? activeShift.userName}
            orders={orders}
            varianceNoteThreshold={outletSettings.cashVarianceNoteThreshold}
            theme={theme}
            onCloseShift={handleCloseShift}
          />
        )}

        {screen === 'K9' && (
          <K9SyncStatus
            outbox={outbox}
            users={users}
            isOffline={isEffectivelyOffline}
            deviceToken={deviceToken}
            lastSyncMessage={lastSyncMessage}
            clockWarning={clockWarning}
            theme={theme}
            onSaveDeviceToken={handleSaveDeviceToken}
            onSyncNow={runSync}
            onRetryMutation={handleRetryMutation}
            onClearRejected={handleClearRejected}
            onForceDiscardDevice={handleForceDiscardDevice}
            onNotify={notify}
          />
        )}
      </main>

      <CashMovementModal
        open={cashModalOpen}
        theme={theme}
        movements={activeShift.cashMovements ?? []}
        requiresManagerPin={
          activeShift.userId !== activeUser.id && !can(activeUser.role, 'admin:reports')
        }
        users={users}
        onAdd={handleAddCashMovement}
        onDelete={handleDeleteCashMovement}
        onClose={() => setCashModalOpen(false)}
      />

      <PosToastContainer toasts={toasts} theme={theme} onDismiss={dismissToast} />
    </div>
  );
}

