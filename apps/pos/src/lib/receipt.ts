import {
  classifyMenuStation,
  formatOrderCode,
  isQzTrayAvailable,
  isValidPrinterBridgeUrl,
  listAvailableQzPrinters,
  NetworkPrinter,
  QzTrayPrinter,
  renderCheckerTicketEscPos,
  renderCheckerTicketHtml,
  renderReceiptEscPos,
  renderReceiptHtml,
  type CheckerTicketModel,
  type EscPosRenderOptions,
  type ReceiptModel,
  type ReceiptPaperWidth,
  type ThermalPrinterAdapter,
} from '@coffee-and-cue/shared';
import {
  getOutletSettings,
  getPrinterConfig,
  posDb,
  type LocalOrder,
  type LocalPrinterConfig,
  type LocalUser,
} from './db.js';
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

export class PrinterPopupBlockedError extends Error {
  readonly code = 'POPUP_BLOCKED' as const;
  constructor() {
    super(
      'Jendela cetak struk diblokir browser. Izinkan pop-up untuk situs kasir ini, atau pilih mode Jembatan Jaringan / QZ Tray di layar Sinkronisasi Data.'
    );
    this.name = 'PrinterPopupBlockedError';
  }
}

export class ScreenPreviewPrinter implements ThermalPrinterAdapter {
  readonly name = 'ScreenPreview' as const;

  async printRaw(html: string): Promise<void> {
    if (typeof window === 'undefined') return;

    // Prefer a hidden same-tab iframe so the print dialog always opens cleanly over the POS tab
    // without spawning orphaned popups that block Chromium's shared main thread.
    if (typeof document !== 'undefined' && document.body && typeof document.createElement === 'function') {
      const iframe = document.createElement('iframe');
      iframe.setAttribute('aria-hidden', 'true');
      iframe.style.position = 'fixed';
      iframe.style.right = '0';
      iframe.style.bottom = '0';
      iframe.style.width = '0';
      iframe.style.height = '0';
      iframe.style.border = '0';
      iframe.style.visibility = 'hidden';

      let cleaned = false;
      const cleanup = () => {
        if (cleaned) return;
        cleaned = true;
        window.setTimeout(() => {
          iframe.remove();
        }, 300);
      };

      await new Promise<void>((resolve) => {
        let safetyTimer = 0;
        const finish = () => {
          window.clearTimeout(safetyTimer);
          resolve();
        };

        iframe.onload = () => {
          const frameWin = iframe.contentWindow;
          if (!frameWin) {
            cleanup();
            finish();
            return;
          }
          frameWin.addEventListener('afterprint', cleanup, { once: true });
          window.setTimeout(() => {
            try {
              frameWin.focus();
              frameWin.print();
            } catch {
              // Ignore print cancellation
            } finally {
              finish();
              // Safety cleanup if browser does not fire afterprint
              window.setTimeout(cleanup, 60_000);
            }
          }, 40);
        };

        safetyTimer = window.setTimeout(() => {
          cleanup();
          finish();
        }, 5_000);

        iframe.srcdoc = html;
        document.body.appendChild(iframe);
      });
      return;
    }

    // Fallback for environments without DOM document
    const win = window.open('', '_blank', 'width=430,height=740');
    if (!win) {
      throw new PrinterPopupBlockedError();
    }
    win.document.open();
    win.document.write(html);
    win.document.close();

    const triggerPrint = () => {
      try {
        win.addEventListener(
          'afterprint',
          () => {
            try {
              win.close();
            } catch {
              // Ignore close error
            }
          },
          { once: true }
        );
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

  async print(
    model: ReceiptModel,
    width: ReceiptPaperWidth = '80mm',
    _options?: EscPosRenderOptions
  ): Promise<void> {
    const html = renderReceiptHtml(model, width);
    await this.printRaw(html);
  }
}

export function resolveConfiguredPrinterAdapter(cfg: LocalPrinterConfig): ThermalPrinterAdapter {
  if (cfg.mode === 'network') {
    return new NetworkPrinter(cfg.networkEndpoint);
  }
  if (cfg.mode === 'qz') {
    return new QzTrayPrinter(cfg.qzPrinterName);
  }
  return new ScreenPreviewPrinter();
}

export {
  QzTrayPrinter,
  NetworkPrinter,
  renderReceiptEscPos,
  renderReceiptHtml,
  isQzTrayAvailable,
  isValidPrinterBridgeUrl,
  listAvailableQzPrinters,
};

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
  const [outlet, printerCfg] = await Promise.all([getOutletSettings(), getPrinterConfig()]);
  const effectiveWidth: ReceiptPaperWidth =
    width ??
    (printerCfg.paperWidthOverride !== 'outlet_default'
      ? printerCfg.paperWidthOverride
      : outlet.receiptWidthMm === 58
        ? '58mm'
        : '80mm');
  const model = await buildPosReceiptModel(order, {
    cashierName: opts?.cashier?.name,
    forceOfflineBadge: opts?.isOffline,
    isReprint: opts?.isReprint,
  });

  const adapter = opts?.adapter ?? resolveConfiguredPrinterAdapter(printerCfg);
  const escOptions: EscPosRenderOptions = printerCfg.openCashDrawer
    ? {}
    : { openCashDrawer: false };
  await adapter.print(model, effectiveWidth, escOptions);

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

export async function buildPosCheckerTicketModel(
  order: LocalOrder,
  opts?: {
    cashierName?: string;
    isReprint?: boolean;
  }
): Promise<CheckerTicketModel> {
  const [outlet, menuList] = await Promise.all([getOutletSettings(), posDb.menuItems.toArray()]);
  const categoryByMenuId = new Map(menuList.map((m) => [m.id, m.category]));

  const activeItems = order.items.filter((it) => it.status === 'active');
  const tableLabel =
    order.type === 'table_play'
      ? `Biliar ${(order.sessions ?? []).map((s) => s.tableCode).filter(Boolean).join(', ') || '-'}`
      : order.type === 'dine_in'
        ? `Meja ${order.dineInTable || '-'}`
        : 'Bawa Pulang';

  return {
    storeName: outlet.outletName,
    orderCode: formatOrderCode(order.id),
    orderType: order.type,
    tableLabel,
    cashierName: opts?.cashierName ?? 'Kasir',
    timestampIso: order.createdAt,
    isReprint: opts?.isReprint,
    items: activeItems.map((it) => {
      const category = categoryByMenuId.get(it.menuItemId);
      return {
        name: it.name,
        qty: it.qty,
        category,
        station: classifyMenuStation(category),
      };
    }),
  };
}

export async function printCheckerTicket(
  order: LocalOrder,
  width?: ReceiptPaperWidth,
  opts?: {
    cashier?: LocalUser | null;
    isReprint?: boolean;
    adapter?: ThermalPrinterAdapter;
  }
): Promise<CheckerTicketModel> {
  const [outlet, printerCfg] = await Promise.all([getOutletSettings(), getPrinterConfig()]);
  const effectiveWidth: ReceiptPaperWidth =
    width ??
    (printerCfg.paperWidthOverride !== 'outlet_default'
      ? printerCfg.paperWidthOverride
      : outlet.receiptWidthMm === 58
        ? '58mm'
        : '80mm');

  const model = await buildPosCheckerTicketModel(order, {
    cashierName: opts?.cashier?.name,
    isReprint: opts?.isReprint,
  });
  if (model.items.length === 0) {
    throw new Error('Tidak ada item F&B aktif pada pesanan ini untuk dicetak ke dapur/bar.');
  }

  const html = renderCheckerTicketHtml(model, effectiveWidth);
  const escBytes = renderCheckerTicketEscPos(model, effectiveWidth);
  const adapter = opts?.adapter ?? resolveConfiguredPrinterAdapter(printerCfg);
  if (adapter.printRaw) {
    await adapter.printRaw(html, escBytes, effectiveWidth);
  } else {
    throw new Error(`Adapter printer ${adapter.name} tidak mendukung cetak tiket dapur/bar.`);
  }
  return model;
}

export async function printSampleTestReceipt(overrideCfg?: LocalPrinterConfig): Promise<void> {
  const [outlet, savedCfg] = await Promise.all([getOutletSettings(), getPrinterConfig()]);
  const cfg = overrideCfg ?? savedCfg;
  const effectiveWidth: ReceiptPaperWidth =
    cfg.paperWidthOverride !== 'outlet_default'
      ? cfg.paperWidthOverride
      : outlet.receiptWidthMm === 58
        ? '58mm'
        : '80mm';

  const nowIso = new Date().toISOString();
  const sampleModel: ReceiptModel = {
    storeName: outlet.outletName,
    storeAddress: outlet.outletAddress,
    orderId: '00000000-0000-4000-8000-000000000001',
    orderCode: 'TES-PRN',
    receiptToken: 'tes-printer-kasir-lokal-01',
    receiptUrl: `${resolvePublicWebOrigin()}/`,
    orderType: 'dine_in',
    dineInTable: 'BAR-01',
    cashierName: 'Tes Perangkat Kasir',
    timestampIso: nowIso,
    sessions: [],
    items: [
      {
        name: 'Tes Koneksi Printer Struk',
        qty: 1,
        unitPrice: 28_000,
        lineTotal: 28_000,
        status: 'active',
      },
    ],
    subtotal: 28_000,
    discount: 0,
    discountReason: null,
    service: 1_400,
    tax: 2_940,
    total: 32_340,
    taxBreakdown: [],
    payments: [{ method: 'qris', amount: 32_340 }],
    changeAmount: 0,
    isOfflineUnsynced: false,
    isReprint: false,
  };

  const adapter = resolveConfiguredPrinterAdapter(cfg);
  await adapter.print(sampleModel, effectiveWidth, { openCashDrawer: false });
}
