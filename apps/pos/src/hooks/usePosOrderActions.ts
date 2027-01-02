import { formatOrderCode, type OrderType } from '@coffee-and-cue/shared';
import {
  getPrinterConfig,
  posDb,
  type LocalOrder,
  type LocalOutletSettings,
  type LocalPayment,
  type LocalShift,
  type LocalUser,
} from '../lib/db.js';
import { generateReceiptTokenBrowser } from '../lib/crypto.js';
import { recomputeLocalOrderTotals } from '../lib/order-calc.js';
import { printCheckerTicket } from '../lib/receipt.js';
import { enqueueMutation, newUuid } from '../lib/sync.js';
import type { PosScreen } from '../components/PosTopBar.js';
import type { PosNotifyInput } from '../components/PosToast.js';
import type { CartLine } from '../screens/K3PosHome.js';

export interface PosOrderActionsParams {
  activeUser: LocalUser | null;
  activeShift: LocalShift | null;
  editingOrder: LocalOrder | null;
  outletSettings: LocalOutletSettings;
  setEditingOrder: (order: LocalOrder | null) => void;
  setPayingOrder: (order: LocalOrder | null) => void;
  onOpenPayment?: (order: LocalOrder, source: 'K3' | 'K4' | 'K7') => void;
  resetK3Draft?: () => void;
  setScreen: (screen: PosScreen) => void;
  refreshState: () => Promise<void>;
  runSync: () => Promise<void>;
  notify?: (toast: PosNotifyInput) => void;
}

export function usePosOrderActions(params: PosOrderActionsParams) {
  const {
    activeUser,
    activeShift,
    editingOrder,
    outletSettings,
    setEditingOrder,
    setPayingOrder,
    onOpenPayment,
    resetK3Draft,
    setScreen,
    refreshState,
    runSync,
    notify,
  } = params;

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
      type: editingOrder
        ? editingOrder.type
        : existingSessions.length > 0
          ? 'table_play'
          : data.orderType,
      dineInTable: editingOrder ? editingOrder.dineInTable : data.dineInTable || null,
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

    if (!editingOrder) {
      resetK3Draft?.();
    }
    setEditingOrder(null);
    await refreshState();
    void runSync();

    if (data.proceedToPay) {
      if (onOpenPayment) {
        onOpenPayment(savedOrder, 'K3');
      } else {
        setPayingOrder(savedOrder);
        setScreen('K6');
      }
    } else {
      const printerCfg = await getPrinterConfig();
      const hasActiveFnb = savedOrder.items.some((it) => it.status === 'active');
      if (printerCfg.autoPrintChecker && hasActiveFnb) {
        void printCheckerTicket(savedOrder, undefined, { cashier: activeUser }).catch((err) => {
          notify?.({
            tone: 'warning',
            durationMs: 6000,
            message:
              err instanceof Error
                ? `Pesanan tersimpan, namun tiket dapur gagal dicetak: ${err.message}`
                : 'Pesanan tersimpan, namun gagal mencetak tiket dapur otomatis. Cetak manual dari menu Terbuka.',
          });
        });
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

  const handleVoidOrderItem = async (
    orderId: string,
    itemId: string,
    reason: string,
    approver?: LocalUser
  ) => {
    if (!activeUser) return;
    const ord = await posDb.orders.get(orderId);
    if (!ord || ord.status !== 'open') return;
    const updatedItems = ord.items.map((it) =>
      it.id === itemId ? { ...it, status: 'void' as const, voidReason: reason } : it
    );
    const remainingFnbSub = updatedItems
      .filter((it) => it.status === 'active')
      .reduce((sum, it) => sum + it.qty * it.unitPrice, 0);
    const remainingSessionSub = (ord.sessions ?? [])
      .filter((s) => s.amount > 0)
      .reduce((sum, s) => sum + s.amount, 0);
    const nextRawSubtotal = remainingFnbSub + remainingSessionSub;
    if (ord.discount > nextRawSubtotal) {
      throw new Error(
        'Diskon pada pesanan ini lebih besar dari sisa tagihan setelah item dibatalkan. Kurangi atau hapus diskon melalui tombol Ubah terlebih dahulu.'
      );
    }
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
      approver,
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
      voidReason: `Digabung ke pesanan #${formatOrderCode(targetOrderId)}`,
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

  return {
    handleSaveOpenOrder,
    handleCompletePayment,
    handleVoidOrder,
    handleVoidOrderItem,
    handleSplitOrder,
    handleMergeOrder,
  };
}
