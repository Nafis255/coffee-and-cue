import { useCallback, useEffect, useRef, useState } from 'react';
import { calculateOrderTotals, calculateSessionCharge, type OrderType } from '@coffee-and-cue/shared';
import {
  computeIdleLockState,
  DEFAULT_OUTLET_SETTINGS,
  ensureLocalSeed,
  getMeta,
  getOutletSettings,
  getPrinterConfig,
  posDb,
  setMeta,
  type LocalMenuItem,
  type LocalOrder,
  type LocalOutletSettings,
  type LocalPayment,
  type LocalPlayTable,
  type LocalRatePlan,
  type LocalShift,
  type LocalTableSession,
  type LocalUser,
  type OutboxMutation,
} from './lib/db.js';
import { generateReceiptTokenBrowser, signActorProofBrowser } from './lib/crypto.js';
import { printCheckerTicket } from './lib/receipt.js';
import {
  enqueueMutation,
  flushOutbox,
  newUuid,
  pullMasterData,
  retryRejectedMutation,
} from './lib/sync.js';
import { usePosRealtimeEvents } from './lib/useRealtimeEvents.js';
import { CashMovementModal } from './components/CashMovementModal.js';
import {
  PosToastContainer,
  type PosNotifyInput,
  type PosToastItem,
} from './components/PosToast.js';
import { PosTopBar, type PosScreen } from './components/PosTopBar.js';
import { K1PinLogin } from './screens/K1PinLogin.js';
import { K2OpenShift, type PreviousShiftHandover } from './screens/K2OpenShift.js';
import { K3PosHome, type CartLine } from './screens/K3PosHome.js';
import { K4TableMap } from './screens/K4TableMap.js';
import { K6Payment } from './screens/K6Payment.js';
import { K7OpenOrders } from './screens/K7OpenOrders.js';
import { K8CloseShift, type ShiftCloseHandover } from './screens/K8CloseShift.js';
import { K9SyncStatus } from './screens/K9SyncStatus.js';

function recomputeLocalOrderTotals(
  items: LocalOrder['items'],
  sessions: LocalTableSession[],
  discount: number,
  outletSettings: LocalOutletSettings
) {
  const fnbLines = items
    .filter((it) => it.status === 'active')
    .map((it) => ({
      id: it.id,
      qty: it.qty,
      unitPrice: it.unitPrice,
      taxCategory: it.taxCategory,
      status: 'active' as const,
    }));
  const sessionLines = sessions
    .filter((s) => s.amount > 0)
    .map((s) => ({
      id: s.id,
      qty: 1,
      unitPrice: s.amount,
      taxCategory: s.taxCategory,
      status: 'active' as const,
    }));
  const allLines = [...sessionLines, ...fnbLines];
  const rawSub = allLines.reduce((s, l) => s + l.qty * l.unitPrice, 0);
  return calculateOrderTotals(allLines, Math.min(discount, rawSub), {
    serviceChargeBps: outletSettings.serviceBps,
    taxRatesBps: {
      fnb: outletSettings.taxBpsFnb,
      hiburan: outletSettings.taxBpsHiburan,
      hiburan_khusus: outletSettings.taxBpsHiburanKhusus,
    },
  });
}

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
  const [editingOrder, setEditingOrder] = useState<LocalOrder | null>(null);
  const [payingOrder, setPayingOrder] = useState<LocalOrder | null>(null);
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

  const runSync = useCallback(async () => {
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
    ['master.changed', 'table.updated'],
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
    async (notice?: string) => {
      const previousUser = activeUser;
      setIdleWarningSec(null);
      setLockNotice(typeof notice === 'string' && notice.trim() ? notice : null);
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
          `Layar kasir dikunci otomatis setelah ${outletSettings.posIdleLockMinutes} menit tanpa aktivitas.`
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

  const handleSaveOpenOrder = async (data: {
    orderType: OrderType;
    dineInTable: string;
    lines: CartLine[];
    discount: number;
    discountReason: string;
    proceedToPay: boolean;
    approver?: LocalUser;
  }) => {
    if (!activeUser || !activeShift) return;

    const prevItems = editingOrder?.items ?? [];
    const prevActiveItems = prevItems.filter((i) => i.status === 'active');
    const prevVoidItems = prevItems.filter((i) => i.status === 'void');
    const prevQtyByMenuId = new Map<string, number>();
    for (const it of prevActiveItems) {
      prevQtyByMenuId.set(it.menuItemId, (prevQtyByMenuId.get(it.menuItemId) ?? 0) + it.qty);
    }

    let orderItems: LocalOrder['items'];
    const addedDeltaItems: Array<{
      id: string;
      menuItemId: string;
      qty: number;
      unitPrice: number;
    }> = [];

    if (!editingOrder) {
      orderItems = data.lines.map((l) => ({
        id: newUuid(),
        menuItemId: l.menuItem.id,
        name: l.menuItem.name,
        qty: l.qty,
        unitPrice: l.menuItem.price,
        taxCategory: l.menuItem.taxCategory,
        status: 'active' as const,
      }));
    } else {
      // V3-CRIT-02: Preserve existing order_item IDs and append added deltas as separate rows
      // with identical UUIDs so server order_items stay 1:1 with local IndexedDB for voidItem.
      const newlyAddedLocalItems: LocalOrder['items'] = [];
      for (const l of data.lines) {
        const prevQty = prevQtyByMenuId.get(l.menuItem.id) ?? 0;
        const diff = l.qty - prevQty;
        if (diff > 0) {
          const newItemId = newUuid();
          newlyAddedLocalItems.push({
            id: newItemId,
            menuItemId: l.menuItem.id,
            name: l.menuItem.name,
            qty: diff,
            unitPrice: l.menuItem.price,
            taxCategory: l.menuItem.taxCategory,
            status: 'active' as const,
          });
          addedDeltaItems.push({
            id: newItemId,
            menuItemId: l.menuItem.id,
            qty: diff,
            unitPrice: l.menuItem.price,
          });
        }
      }
      orderItems = [...prevActiveItems, ...newlyAddedLocalItems, ...prevVoidItems];
    }

    const existingSessions = editingOrder?.sessions ?? [];
    const totals = recomputeLocalOrderTotals(orderItems, existingSessions, data.discount, outletSettings);

    const nowIso = new Date().toISOString();
    const orderId = editingOrder ? editingOrder.id : newUuid();
    const receiptToken = editingOrder?.receiptToken ?? generateReceiptTokenBrowser();

    const savedOrder: LocalOrder = {
      id: orderId,
      shiftId: editingOrder?.shiftId ?? activeShift.id,
      type: existingSessions.length > 0 ? 'table_play' : data.orderType,
      dineInTable: data.dineInTable || null,
      status: 'open',
      items: orderItems,
      ...(existingSessions.length > 0 ? { sessions: existingSessions } : {}),
      subtotal: totals.subtotal,
      discount: totals.discount,
      discountReason: data.discountReason || null,
      service: totals.service,
      tax: totals.tax,
      total: totals.total,
      taxBreakdown: totals.taxBreakdown,
      payments: editingOrder?.payments ?? [],
      receiptToken,
      createdAt: editingOrder?.createdAt ?? nowIso,
      paidAt: null,
      voidReason: null,
    };

    await posDb.orders.put(savedOrder);

    if (!editingOrder) {
      await enqueueMutation({
        type: 'order.create',
        actor: activeUser,
        payload: {
          orderId,
          shiftId: activeShift.id,
          type: data.orderType,
          dineInTable: data.dineInTable || undefined,
          receiptToken,
          items: orderItems.map((it) => ({
            id: it.id,
            menuItemId: it.menuItemId,
            qty: it.qty,
            unitPrice: it.unitPrice,
          })),
        },
      });
    } else if (addedDeltaItems.length > 0) {
      await enqueueMutation({
        type: 'order.addItems',
        actor: activeUser,
        payload: {
          orderId,
          items: addedDeltaItems,
        },
      });
    }

    // V3-CRIT-03: Sync discount changes including clearing an existing discount back to 0
    if (totals.discount !== (editingOrder?.discount ?? 0)) {
      await enqueueMutation({
        type: 'order.applyDiscount',
        actor: activeUser,
        approver: data.approver,
        payload: {
          orderId,
          discount: totals.discount,
          reason:
            totals.discount > 0
              ? data.discountReason || 'Diskon kasir'
              : 'Hapus diskon',
        },
      });
    }

    setEditingOrder(null);
    await refreshState();
    void runSync();

    if (data.proceedToPay) {
      setPayingOrder(savedOrder);
      setScreen('K6');
    } else {
      const printerCfg = await getPrinterConfig();
      const hasActiveFnb = savedOrder.items.some((it) => it.status === 'active');
      if (printerCfg.autoPrintChecker && hasActiveFnb) {
        void printCheckerTicket(savedOrder, undefined, { cashier: activeUser }).catch(
          () => undefined
        );
      }
      setScreen('K7');
    }
  };

  const handleCompletePayment = async (
    orderId: string,
    paymentList: LocalPayment[]
  ): Promise<LocalOrder> => {
    if (!activeUser || !activeShift) {
      throw new Error('Tidak ada shift aktif');
    }
    const existing = await posDb.orders.get(orderId);
    if (!existing) throw new Error('Pesanan tidak ditemukan');

    const stampedPayments: LocalPayment[] = paymentList.map((p) => ({
      ...p,
      shiftId: activeShift.id,
    }));
    const updated: LocalOrder = {
      ...existing,
      status: 'paid',
      payments: stampedPayments,
      paidAt: new Date().toISOString(),
    };
    await posDb.orders.put(updated);

    await enqueueMutation({
      type: 'order.pay',
      actor: activeUser,
      payload: {
        orderId,
        shiftId: activeShift.id,
        payments: stampedPayments.map((p) => ({
          id: p.id,
          method: p.method,
          amount: p.amount,
          ...(p.tendered !== undefined ? { tendered: p.tendered } : {}),
          ...(p.reference ? { reference: p.reference } : {}),
        })),
      },
    });

    await refreshState();
    void runSync();
    return updated;
  };

  const handleStartTable = async (
    table: LocalPlayTable,
    opts?: { plannedMinutes?: number | null; payUpfront?: boolean }
  ): Promise<LocalOrder> => {
    if (!activeUser || !activeShift) throw new Error('Shift belum dibuka');
    const busy = orders.some(
      (o) =>
        o.status !== 'void' &&
        (o.sessions ?? []).some((s) => s.tableId === table.id && s.endedAt === null)
    );
    if (busy) throw new Error(`Meja ${table.code} sedang digunakan`);

    const orderId = newUuid();
    const sessionId = newUuid();
    const now = new Date();
    const nowIso = now.toISOString();
    const receiptToken = generateReceiptTokenBrowser();
    const plannedMinutes =
      opts?.plannedMinutes && opts.plannedMinutes > 0 ? Math.round(opts.plannedMinutes) : null;

    let initialAmount = 0;
    let initialBreakdown: LocalTableSession['rateBreakdown'] = [];
    if (plannedMinutes !== null) {
      const plannedEnd = new Date(now.getTime() + plannedMinutes * 60_000);
      const charge = calculateSessionCharge({
        tableType: table.type,
        startedAt: now,
        endedAt: plannedEnd,
        ratePlans,
        openTime: outletSettings.openTime,
        closeTime: outletSettings.closeTime,
        roundUpMinutes: outletSettings.sessionRoundUpMinutes,
        minimumMinutes: outletSettings.sessionMinimumMinutes,
        holidays: outletSettings.holidays,
      });
      initialAmount = charge.totalAmount;
      initialBreakdown = charge.rows.map((r) => ({
        label: r.planName,
        minutes: r.minutes,
        amount: r.amount,
      }));
    }

    const session: LocalTableSession = {
      id: sessionId,
      tableId: table.id,
      tableCode: table.code,
      taxCategory: table.taxCategory,
      startedAt: nowIso,
      endedAt: null,
      plannedMinutes,
      ...(plannedMinutes !== null ? { billedMinutes: plannedMinutes } : {}),
      amount: initialAmount,
      rateBreakdown: initialBreakdown,
    };

    const totals = recomputeLocalOrderTotals([], [session], 0, outletSettings);

    const newOrder: LocalOrder = {
      id: orderId,
      shiftId: activeShift.id,
      type: 'table_play',
      dineInTable: table.code,
      status: 'open',
      items: [],
      sessions: [session],
      subtotal: totals.subtotal,
      discount: totals.discount,
      discountReason: null,
      service: totals.service,
      tax: totals.tax,
      total: totals.total,
      taxBreakdown: totals.taxBreakdown,
      payments: [],
      receiptToken,
      createdAt: nowIso,
      paidAt: null,
      voidReason: null,
    };

    await posDb.orders.put(newOrder);
    await enqueueMutation({
      type: 'table.start',
      actor: activeUser,
      payload: {
        sessionId,
        tableId: table.id,
        orderId,
        shiftId: activeShift.id,
        receiptToken,
        ...(plannedMinutes !== null ? { plannedMinutes } : {}),
      },
    });
    await refreshState();
    void runSync();

    if (opts?.payUpfront && plannedMinutes !== null) {
      setPayingOrder(newOrder);
      setScreen('K6');
    }
    return newOrder;
  };

  const handleExtendTable = async (table: LocalPlayTable, addMinutes: number) => {
    if (!activeUser) throw new Error('Kasir belum aktif');
    const ord = orders.find(
      (o) =>
        o.status === 'open' &&
        (o.sessions ?? []).some((s) => s.tableId === table.id && s.endedAt === null)
    );
    if (!ord || !ord.sessions) {
      throw new Error('Pesanan sudah lunas (Prepaid) atau sesi tidak ditemukan');
    }
    const running = ord.sessions.find((s) => s.tableId === table.id && s.endedAt === null);
    if (!running) throw new Error('Sesi meja sudah berakhir');

    const newPlannedMinutes = (running.plannedMinutes ?? 60) + Math.round(addMinutes);
    const startedAt = new Date(running.startedAt);
    const plannedEnd = new Date(startedAt.getTime() + newPlannedMinutes * 60_000);
    const charge = calculateSessionCharge({
      tableType: table.type,
      startedAt,
      endedAt: plannedEnd,
      ratePlans,
      openTime: outletSettings.openTime,
      closeTime: outletSettings.closeTime,
      roundUpMinutes: outletSettings.sessionRoundUpMinutes,
      minimumMinutes: outletSettings.sessionMinimumMinutes,
      holidays: outletSettings.holidays,
    });

    const updatedSessions: LocalTableSession[] = ord.sessions.map((s) =>
      s.id === running.id
        ? {
            ...s,
            plannedMinutes: newPlannedMinutes,
            billedMinutes: newPlannedMinutes,
            amount: charge.totalAmount,
            rateBreakdown: charge.rows.map((r) => ({
              label: r.planName,
              minutes: r.minutes,
              amount: r.amount,
            })),
          }
        : s
    );

    const totals = recomputeLocalOrderTotals(ord.items, updatedSessions, ord.discount, outletSettings);
    await posDb.orders.put({
      ...ord,
      sessions: updatedSessions,
      ...totals,
    });
    await enqueueMutation({
      type: 'table.extend',
      actor: activeUser,
      payload: {
        sessionId: running.id,
        addMinutes: Math.round(addMinutes),
      },
    });
    await refreshState();
    void runSync();
  };

  const handleMoveTable = async (fromTable: LocalPlayTable, toTable: LocalPlayTable) => {
    if (!activeUser) throw new Error('Kasir belum aktif');
    const ord = orders.find(
      (o) =>
        o.status !== 'void' &&
        (o.sessions ?? []).some((s) => s.tableId === fromTable.id && s.endedAt === null)
    );
    if (!ord || !ord.sessions) throw new Error('Sesi meja asal tidak ditemukan');
    const running = ord.sessions.find((s) => s.tableId === fromTable.id && s.endedAt === null);
    if (!running) throw new Error('Sesi meja sudah berakhir');

    const now = new Date();
    const startedAt = new Date(running.startedAt);
    const toSessionId = newUuid();
    let updatedSessions: LocalTableSession[];

    if (running.plannedMinutes && running.plannedMinutes > 0) {
      const elapsedMin = Math.max(0, Math.floor((now.getTime() - startedAt.getTime()) / 60_000));
      const remainingMin = Math.max(1, running.plannedMinutes - elapsedMin);
      updatedSessions = [
        ...ord.sessions.map((s) =>
          s.id === running.id ? { ...s, endedAt: now.toISOString() } : s
        ),
        {
          id: toSessionId,
          tableId: toTable.id,
          tableCode: toTable.code,
          taxCategory: toTable.taxCategory,
          startedAt: now.toISOString(),
          endedAt: null,
          plannedMinutes: remainingMin,
          amount: 0,
          rateBreakdown: [],
        },
      ];
    } else {
      const safeEnd = now > startedAt ? now : new Date(startedAt.getTime() + 60_000);
      const charge = calculateSessionCharge({
        tableType: fromTable.type,
        startedAt,
        endedAt: safeEnd,
        ratePlans,
        openTime: outletSettings.openTime,
        closeTime: outletSettings.closeTime,
        roundUpMinutes: outletSettings.sessionRoundUpMinutes,
        minimumMinutes: outletSettings.sessionMinimumMinutes,
        holidays: outletSettings.holidays,
      });
      updatedSessions = [
        ...ord.sessions.map((s) =>
          s.id === running.id
            ? {
                ...s,
                endedAt: now.toISOString(),
                billedMinutes: charge.billedMinutes,
                amount: charge.totalAmount,
                rateBreakdown: charge.rows.map((r) => ({
                  label: r.planName,
                  minutes: r.minutes,
                  amount: r.amount,
                })),
              }
            : s
        ),
        {
          id: toSessionId,
          tableId: toTable.id,
          tableCode: toTable.code,
          taxCategory: toTable.taxCategory,
          startedAt: now.toISOString(),
          endedAt: null,
          amount: 0,
          rateBreakdown: [],
        },
      ];
    }

    const updatedOrder: LocalOrder =
      ord.status === 'open'
        ? {
            ...ord,
            dineInTable: toTable.code,
            sessions: updatedSessions,
            ...recomputeLocalOrderTotals(ord.items, updatedSessions, ord.discount, outletSettings),
          }
        : {
            ...ord,
            dineInTable: toTable.code,
            sessions: updatedSessions,
          };

    await posDb.orders.put(updatedOrder);
    await enqueueMutation({
      type: 'table.move',
      actor: activeUser,
      payload: {
        fromSessionId: running.id,
        toSessionId,
        toTableId: toTable.id,
      },
    });
    await refreshState();
    void runSync();
  };

  const handleEndTable = async (table: LocalPlayTable) => {
    if (!activeUser) throw new Error('Kasir belum aktif');
    const ord = orders.find(
      (o) =>
        o.status !== 'void' &&
        (o.sessions ?? []).some((s) => s.tableId === table.id && s.endedAt === null)
    );
    if (!ord || !ord.sessions) throw new Error('Sesi meja tidak ditemukan');
    const running = ord.sessions.find((s) => s.tableId === table.id && s.endedAt === null);
    if (!running) throw new Error('Sesi meja sudah berakhir');

    const now = new Date();
    const startedAt = new Date(running.startedAt);
    let billedMinutes: number;
    let finalAmount: number;
    let finalBreakdown: LocalTableSession['rateBreakdown'];

    if (running.plannedMinutes && running.plannedMinutes > 0) {
      // Opsi A: Fixed package price locked to plannedMinutes (no overtime charge)
      billedMinutes = running.plannedMinutes;
      if (running.amount > 0) {
        finalAmount = running.amount;
        finalBreakdown = running.rateBreakdown;
      } else {
        const plannedEnd = new Date(startedAt.getTime() + running.plannedMinutes * 60_000);
        const charge = calculateSessionCharge({
          tableType: table.type,
          startedAt,
          endedAt: plannedEnd,
          ratePlans,
          openTime: outletSettings.openTime,
          closeTime: outletSettings.closeTime,
          roundUpMinutes: outletSettings.sessionRoundUpMinutes,
          minimumMinutes: outletSettings.sessionMinimumMinutes,
          holidays: outletSettings.holidays,
        });
        finalAmount = charge.totalAmount;
        finalBreakdown = charge.rows.map((r) => ({
          label: r.planName,
          minutes: r.minutes,
          amount: r.amount,
        }));
      }
    } else {
      const safeEnd = now > startedAt ? now : new Date(startedAt.getTime() + 60_000);
      const charge = calculateSessionCharge({
        tableType: table.type,
        startedAt,
        endedAt: safeEnd,
        ratePlans,
        openTime: outletSettings.openTime,
        closeTime: outletSettings.closeTime,
        roundUpMinutes: outletSettings.sessionRoundUpMinutes,
        minimumMinutes: outletSettings.sessionMinimumMinutes,
        holidays: outletSettings.holidays,
      });
      billedMinutes = charge.billedMinutes;
      finalAmount = charge.totalAmount;
      finalBreakdown = charge.rows.map((r) => ({
        label: r.planName,
        minutes: r.minutes,
        amount: r.amount,
      }));
    }

    const updatedSessions: LocalTableSession[] = ord.sessions.map((s) =>
      s.id === running.id
        ? {
            ...s,
            endedAt: now.toISOString(),
            billedMinutes,
            amount: finalAmount,
            rateBreakdown: finalBreakdown,
          }
        : s
    );

    const updatedOrder: LocalOrder =
      ord.status === 'open'
        ? {
            ...ord,
            sessions: updatedSessions,
            ...recomputeLocalOrderTotals(ord.items, updatedSessions, ord.discount, outletSettings),
          }
        : {
            ...ord,
            sessions: updatedSessions,
          };

    await posDb.orders.put(updatedOrder);
    await enqueueMutation({
      type: 'table.end',
      actor: activeUser,
      payload: {
        sessionId: running.id,
      },
    });
    await refreshState();
    void runSync();
    return {
      order: updatedOrder,
      billedMinutes,
      amount: finalAmount,
    };
  };

  const handleVoidOrder = async (orderId: string, reason: string, approver?: LocalUser) => {
    if (!activeUser) return;
    await posDb.orders.update(orderId, {
      status: 'void',
      voidReason: reason,
      voidedShiftId: activeShift?.id ?? null,
    });
    await enqueueMutation({
      type: 'order.void',
      actor: activeUser,
      approver,
      payload: { orderId, reason },
    });
    await refreshState();
    void runSync();
  };

  const handleVoidOrderItem = async (orderId: string, itemId: string, reason: string) => {
    if (!activeUser) return;
    const ord = await posDb.orders.get(orderId);
    if (!ord || ord.status !== 'open') return;
    const updatedItems = ord.items.map((it) =>
      it.id === itemId ? { ...it, status: 'void' as const, voidReason: reason } : it
    );
    const totals = recomputeLocalOrderTotals(
      updatedItems,
      ord.sessions ?? [],
      ord.discount,
      outletSettings
    );
    await posDb.orders.put({
      ...ord,
      items: updatedItems,
      ...totals,
    });
    await enqueueMutation({
      type: 'order.voidItem',
      actor: activeUser,
      payload: { orderId, orderItemId: itemId, reason },
    });
    await refreshState();
    void runSync();
  };

  const handleSplitOrder = async (
    sourceOrderId: string,
    itemIds: string[],
    newDineInTable?: string
  ) => {
    if (!activeUser) return;
    const sourceOrder = await posDb.orders.get(sourceOrderId);
    if (!sourceOrder || sourceOrder.status !== 'open') {
      throw new Error('Hanya pesanan terbuka yang bisa dipisah.');
    }
    if (sourceOrder.discount > 0) {
      throw new Error('Hapus diskon pada pesanan asal terlebih dahulu sebelum memisah tagihan.');
    }

    const selectedSet = new Set(itemIds);
    const movedItems = sourceOrder.items.filter(
      (it) => it.status === 'active' && selectedSet.has(it.id)
    );
    const remainingItems = sourceOrder.items.filter((it) => !selectedSet.has(it.id));
    const remainingActiveCount = remainingItems.filter((it) => it.status === 'active').length;
    const hasSessions = (sourceOrder.sessions?.length ?? 0) > 0;

    if (movedItems.length === 0) {
      throw new Error('Pilih minimal satu item untuk dipindahkan ke tagihan baru.');
    }
    if (remainingActiveCount === 0 && !hasSessions) {
      throw new Error('Minimal sisakan 1 item aktif pada pesanan asal saat memisah tagihan.');
    }

    const newOrderId = newUuid();
    const newReceiptToken = generateReceiptTokenBrowser();
    const trimmedLabel = newDineInTable?.trim() || null;

    const sourceTotals = recomputeLocalOrderTotals(
      remainingItems,
      sourceOrder.sessions ?? [],
      0,
      outletSettings
    );
    const newTotals = recomputeLocalOrderTotals(movedItems, [], 0, outletSettings);

    const updatedSource: LocalOrder = {
      ...sourceOrder,
      items: remainingItems,
      ...sourceTotals,
    };
    const newOrder: LocalOrder = {
      id: newOrderId,
      shiftId: sourceOrder.shiftId,
      type:
        trimmedLabel || sourceOrder.type === 'table_play'
          ? 'dine_in'
          : sourceOrder.type === 'takeaway'
            ? 'takeaway'
            : 'dine_in',
      dineInTable: trimmedLabel ?? sourceOrder.dineInTable,
      status: 'open',
      items: movedItems,
      subtotal: newTotals.subtotal,
      discount: 0,
      discountReason: null,
      service: newTotals.service,
      tax: newTotals.tax,
      total: newTotals.total,
      taxBreakdown: newTotals.taxBreakdown,
      payments: [],
      receiptToken: newReceiptToken,
      createdAt: new Date().toISOString(),
      paidAt: null,
      voidReason: null,
    };

    await posDb.orders.bulkPut([updatedSource, newOrder]);
    await enqueueMutation({
      type: 'order.split',
      actor: activeUser,
      payload: {
        sourceOrderId,
        newOrderId,
        newReceiptToken,
        itemIds: movedItems.map((it) => it.id),
        ...(trimmedLabel ? { newDineInTable: trimmedLabel } : {}),
      },
    });
    await refreshState();
    void runSync();
  };

  const handleMergeOrder = async (sourceOrderId: string, targetOrderId: string) => {
    if (!activeUser || sourceOrderId === targetOrderId) return;
    const [sourceOrder, targetOrder] = await Promise.all([
      posDb.orders.get(sourceOrderId),
      posDb.orders.get(targetOrderId),
    ]);
    if (!sourceOrder || !targetOrder) {
      throw new Error('Pesanan asal atau tujuan tidak ditemukan.');
    }
    if (sourceOrder.status !== 'open' || targetOrder.status !== 'open') {
      throw new Error('Kedua pesanan harus berstatus terbuka untuk digabung.');
    }
    if (sourceOrder.discount > 0) {
      throw new Error('Hapus diskon pada pesanan asal terlebih dahulu sebelum menggabungkan tagihan.');
    }

    const movedItems = sourceOrder.items.filter((it) => it.status === 'active');
    const movedSessions = sourceOrder.sessions ?? [];
    const mergedItems = [...targetOrder.items, ...movedItems];
    const mergedSessions = [...(targetOrder.sessions ?? []), ...movedSessions];

    const targetTotals = recomputeLocalOrderTotals(
      mergedItems,
      mergedSessions,
      targetOrder.discount,
      outletSettings
    );

    const updatedTarget: LocalOrder = {
      ...targetOrder,
      type: mergedSessions.length > 0 ? 'table_play' : targetOrder.type,
      items: mergedItems,
      ...(mergedSessions.length > 0 ? { sessions: mergedSessions } : {}),
      ...targetTotals,
    };
    const closedSource: LocalOrder = {
      ...sourceOrder,
      status: 'void',
      items: sourceOrder.items.filter((it) => it.status !== 'active'),
      sessions: [],
      subtotal: 0,
      discount: 0,
      discountReason: null,
      service: 0,
      tax: 0,
      total: 0,
      taxBreakdown: [],
      voidReason: `Digabung ke pesanan #${targetOrderId.slice(0, 6).toUpperCase()}`,
    };

    await posDb.orders.bulkPut([updatedTarget, closedSource]);
    await enqueueMutation({
      type: 'order.merge',
      actor: activeUser,
      payload: {
        sourceOrderId,
        targetOrderId,
      },
    });
    await refreshState();
    void runSync();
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
    await posDb.outbox.clear();
    await setMeta('deviceToken', '');
    await setMeta('activeUserId', null);
    setDeviceToken('');
    setActiveShift(null);
    setActiveUser(null);
    setLastSyncMessage(`Perangkat dicabut & ${pendingCount} antrean dibuang oleh ${approver.name}.`);
    await refreshState();
  };

  const handleAddCashMovement = async (entry: {
    type: 'in' | 'out';
    amount: number;
    reason: string;
  }) => {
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

  const handleDeleteCashMovement = async (movementId: string) => {
    if (!activeUser || !activeShift) return;
    const nextList = (activeShift.cashMovements ?? []).filter((m) => m.id !== movementId);
    await posDb.shifts.update(activeShift.id, { cashMovements: nextList });
    await enqueueMutation({
      type: 'shift.cashMovement',
      actor: activeUser,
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

  const handleRetryMutation = async (mutationId: string) => {
    if (!activeUser) return;
    await retryRejectedMutation(mutationId, activeUser);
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
    const carryOverTables = carryOverOrders.filter((o) =>
      (o.sessions ?? []).some((s) => s.endedAt === null)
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
        theme === 'night' ? 'bg-smoked-stage text-ink-primary' : 'bg-frosted-day-stage text-ink-parchment'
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
            onCancelEdit={() => setEditingOrder(null)}
            onSaveOpenOrder={handleSaveOpenOrder}
          />
        )}

        {screen === 'K4' && (
          <K4TableMap
            tables={playTables}
            ratePlans={ratePlans}
            orders={orders}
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
            onPayOrder={(order) => {
              setPayingOrder(order);
              setScreen('K6');
            }}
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
            onBack={() => {
              setPayingOrder(null);
              setScreen('K3');
            }}
            onCompletePayment={handleCompletePayment}
            onNotify={notify}
          />
        )}

        {screen === 'K7' && (
          <K7OpenOrders
            orders={orders.filter((o) => o.status === 'open' || o.shiftId === activeShift.id)}
            activeUser={activeUser}
            users={users}
            isOffline={isEffectivelyOffline}
            theme={theme}
            onEditOrder={(order) => {
              setEditingOrder(order);
              setScreen('K3');
            }}
            onPayOrder={(order) => {
              setPayingOrder(order);
              setScreen('K6');
            }}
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
        onAdd={handleAddCashMovement}
        onDelete={handleDeleteCashMovement}
        onClose={() => setCashModalOpen(false)}
      />

      <PosToastContainer toasts={toasts} theme={theme} onDismiss={dismissToast} />
    </div>
  );
}
