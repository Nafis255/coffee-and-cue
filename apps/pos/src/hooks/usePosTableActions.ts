import { calculateSessionCharge } from '@coffee-and-cue/shared';
import {
  posDb,
  type LocalOrder,
  type LocalOutletSettings,
  type LocalPlayTable,
  type LocalRatePlan,
  type LocalShift,
  type LocalTableSession,
  type LocalUser,
} from '../lib/db.js';
import { generateReceiptTokenBrowser } from '../lib/crypto.js';
import { recomputeLocalOrderTotals } from '../lib/order-calc.js';
import { enqueueMutation, newUuid } from '../lib/sync.js';
import type { PosScreen } from '../components/PosTopBar.js';

export interface PosTableActionsParams {
  activeUser: LocalUser | null;
  activeShift: LocalShift | null;
  orders: LocalOrder[];
  ratePlans: LocalRatePlan[];
  outletSettings: LocalOutletSettings;
  setPayingOrder: (order: LocalOrder | null) => void;
  setScreen: (screen: PosScreen) => void;
  refreshState: () => Promise<void>;
  runSync: () => Promise<void>;
}

export function usePosTableActions(params: PosTableActionsParams) {
  const {
    activeUser,
    activeShift,
    orders,
    ratePlans,
    outletSettings,
    setPayingOrder,
    setScreen,
    refreshState,
    runSync,
  } = params;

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

  return {
    handleStartTable,
    handleExtendTable,
    handleMoveTable,
    handleEndTable,
  };
}
