import { useCallback, useEffect, useState } from 'react';
import { calculateOrderTotals, calculateSessionCharge, type OrderType } from '@coffee-and-cue/shared';
import {
  DEFAULT_OUTLET_SETTINGS,
  ensureLocalSeed,
  getMeta,
  getOutletSettings,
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
import {
  enqueueMutation,
  flushOutbox,
  newUuid,
  pullMasterData,
  retryRejectedMutation,
} from './lib/sync.js';
import { CashMovementModal } from './components/CashMovementModal.js';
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
    await pullMasterData();
    await refreshState();
    setClockWarning(res.clockWarning?.message ?? null);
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
  }, [refreshState]);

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

    // Instant realtime sync (< 1s) when Admin updates menu, rates, tables, users, or settings
    let es: EventSource | null = null;
    if (typeof EventSource !== 'undefined') {
      es = new EventSource('/api/v1/events');
      const onRealtimeChange = () => {
        void runSync();
      };
      es.addEventListener('master.changed', onRealtimeChange);
      es.addEventListener('table.updated', onRealtimeChange);
    }

    return () => {
      window.clearInterval(timer);
      es?.close();
    };
  }, [ready, isEffectivelyOffline, deviceToken, runSync]);

  const handleLogin = async (user: LocalUser) => {
    setActiveUser(user);
    await refreshState();
  };

  const handleLogout = async () => {
    const previousUser = activeUser;
    setActiveUser(null);
    await setMeta('activeUserId', null);
    if (previousUser && (previousUser.role === 'owner' || previousUser.role === 'manager')) {
      await posDb.users.update(previousUser.id, {
        pinProofKey: '',
        pinVerifier: undefined,
      });
    }
  };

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
        onOpenShift={handleOpenShift}
        onSwitchUser={handleLogout}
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
        onLogout={handleLogout}
      />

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
    </div>
  );
}
