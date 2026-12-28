import {
  formatOrderCode,
  NetworkPrinter,
  QzTrayPrinter,
  renderReceiptEscPos,
  renderReceiptHtml,
  type ReceiptModel,
  type ReceiptPaperWidth,
  type ThermalPrinterAdapter,
} from '@coffee-and-cue/shared';
import { getOutletSettings, posDb, type LocalOrder, type LocalUser } from './db.js';
import { enqueueMutation, flushOutbox } from './sync.js';

export function resolvePublicWebOrigin(): string {
  const envUrl = (import.meta.env.VITE_PUBLIC_WEB_URL as string | undefined)?.trim();
  if (envUrl) return envUrl.replace(/\/$/, '');
  if (typeof window === 'undefined') return 'https://coffeecue.id';
  if (window.location.port === '5176') {
    return `${window.location.protocol}//${window.location.hostname}:5177`;
  }
  return window.location.origin;
}

export async function buildPosReceiptModel(
  order: LocalOrder,
  opts?: {
    cashierName?: string;
    forceOfflineBadge?: boolean;
    isReprint?: boolean;
  }
): Promise<ReceiptModel> {
  const pendingMutations = await posDb.outbox
    .where('status')
    .equals('pending')
    .toArray()
    .catch(() => []);

  const hasUnsyncedForOrder = pendingMutations.some(
    (m) => (m.payload as { orderId?: string })?.orderId === order.id
  );
  const isOfflineUnsynced =
    Boolean(opts?.forceOfflineBadge) ||
    hasUnsyncedForOrder ||
    (typeof navigator !== 'undefined' && !navigator.onLine);

  const cashTendered = order.payments
    .filter((p) => p.method === 'cash')
    .reduce((s, p) => s + (p.tendered ?? p.amount), 0);
  const cashApplied = order.payments
    .filter((p) => p.method === 'cash')
    .reduce((s, p) => s + p.amount, 0);

  const outlet = await getOutletSettings();

  return {
    storeName: outlet.outletName,
    storeAddress: outlet.outletAddress,
    orderId: order.id,
    orderCode: formatOrderCode(order.id),
    receiptToken: order.receiptToken,
    receiptUrl: `${resolvePublicWebOrigin()}/r/${encodeURIComponent(order.receiptToken)}`,
    orderType: order.type,
    dineInTable: order.dineInTable,
    cashierName: opts?.cashierName,
    timestampIso: order.paidAt ?? order.createdAt,
    sessions: (order.sessions ?? []).map((s) => ({
      tableCode: s.tableCode,
      startedAt: s.startedAt,
      endedAt: s.endedAt,
      billedMinutes: s.billedMinutes,
      amount: s.amount,
      rateBreakdown: s.rateBreakdown,
    })),
    items: order.items.map((it) => ({
      name: it.name,
      qty: it.qty,
      unitPrice: it.unitPrice,
      lineTotal: it.qty * it.unitPrice,
      status: it.status,
      voidReason: it.voidReason,
    })),
    subtotal: order.subtotal,
    discount: order.discount,
    discountReason: order.discountReason,
    service: order.service,
    tax: order.tax,
    total: order.total,
    taxBreakdown: order.taxBreakdown,
    payments: order.payments.map((pm) => ({
      method: pm.method,
      amount: pm.amount,
      tendered: pm.tendered,
      reference: pm.reference,
    })),
    changeAmount: Math.max(0, cashTendered - cashApplied),
    isOfflineUnsynced,
    isReprint: opts?.isReprint,
  };
}

export class ScreenPreviewPrinter implements ThermalPrinterAdapter {
  readonly name = 'ScreenPreview' as const;

  async print(model: ReceiptModel, width: ReceiptPaperWidth = '80mm'): Promise<void> {
    if (typeof window === 'undefined') return;
    const win = window.open('', '_blank', 'width=430,height=740');
    if (!win) return;
    const html = renderReceiptHtml(model, width);
    win.document.open();
    win.document.write(html);
    win.document.close();

    const triggerPrint = () => {
      try {
        win.focus();
        win.print();
      } catch {
        // Ignore if popup was closed before print triggered
      }
    };

    if (win.document.readyState === 'complete') {
      window.setTimeout(triggerPrint, 50);
    } else {
      win.addEventListener('load', triggerPrint, { once: true });
    }
  }
}

export { QzTrayPrinter, NetworkPrinter, renderReceiptEscPos, renderReceiptHtml };

export async function printThermalReceipt(
  order: LocalOrder,
  width?: ReceiptPaperWidth,
  opts?: {
    cashier?: LocalUser | null;
    isOffline?: boolean;
    isReprint?: boolean;
    adapter?: ThermalPrinterAdapter;
  }
): Promise<ReceiptModel> {
  const outlet = await getOutletSettings();
  const effectiveWidth: ReceiptPaperWidth =
    width ?? (outlet.receiptWidthMm === 58 ? '58mm' : '80mm');
  const model = await buildPosReceiptModel(order, {
    cashierName: opts?.cashier?.name,
    forceOfflineBadge: opts?.isOffline,
    isReprint: opts?.isReprint,
  });

  const adapter = opts?.adapter ?? new ScreenPreviewPrinter();
  await adapter.print(model, effectiveWidth);

  if (opts?.isReprint && opts?.cashier) {
    await enqueueMutation({
      type: 'receipt.reprint',
      actor: opts.cashier,
      payload: {
        orderId: order.id,
        width: effectiveWidth,
        reason: 'Cetak ulang struk kasir',
      },
    });
    void flushOutbox();
  }

  return model;
}
