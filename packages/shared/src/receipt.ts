import type { OrderType, PaymentMethod, TaxCategoryBreakdown } from './index.js';
import { formatRp as formatRupiah } from './money.js';

export type ReceiptPaperWidth = '80mm' | '58mm';

export interface ReceiptRateBreakdownRow {
  label: string;
  minutes: number;
  amount: number;
}

export interface ReceiptSessionRow {
  tableCode: string;
  startedAt: string;
  endedAt: string | null;
  billedMinutes?: number;
  amount: number;
  rateBreakdown: ReceiptRateBreakdownRow[];
}

export interface ReceiptItemRow {
  name: string;
  qty: number;
  unitPrice: number;
  lineTotal: number;
  status: 'active' | 'void';
  voidReason?: string;
}

export interface ReceiptPaymentRow {
  method: PaymentMethod | string;
  amount: number;
  tendered?: number | null;
  reference?: string | null;
}

/**
 * Canonical ReceiptModel (TDD §8.3) shared across POS preview, P2 digital receipt,
 * HTML thermal print, and ESC/POS byte generator (58mm = 32 chars, 80mm = 48 chars).
 */
export interface ReceiptModel {
  storeName: string;
  storeAddress: string;
  orderId: string;
  orderCode: string;
  receiptToken: string;
  receiptUrl: string;
  orderType: OrderType;
  dineInTable?: string | null;
  cashierName?: string;
  timestampIso: string;
  sessions: ReceiptSessionRow[];
  items: ReceiptItemRow[];
  subtotal: number;
  discount: number;
  discountReason?: string | null;
  service: number;
  tax: number;
  total: number;
  taxBreakdown: TaxCategoryBreakdown[];
  payments: ReceiptPaymentRow[];
  changeAmount: number;
  isOfflineUnsynced: boolean;
  isReprint?: boolean;
}

const TAX_CATEGORY_LABELS: Record<string, string> = {
  fnb: 'PBJT F&B',
  hiburan: 'PBJT Hiburan',
  hiburan_khusus: 'PBJT Hiburan Khusus',
};

const ORDER_TYPE_LABELS: Record<OrderType, string> = {
  dine_in: 'Dine-In',
  takeaway: 'Takeaway',
  table_play: 'Main Meja Biliar',
};

export function formatOrderCode(orderId: string): string {
  if (orderId.startsWith('0000000')) {
    return orderId.slice(-6).toUpperCase();
  }
  return orderId.replace(/-/g, '').slice(0, 8).toUpperCase();
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatLineColumns(left: string, right: string, cols: number): string {
  const cleanRight = right.trim();
  const maxLeft = Math.max(4, cols - cleanRight.length - 1);
  // Use pure ASCII '..' instead of Unicode ellipsis so CP437/CP850 ESC/POS thermal printers align cleanly
  const clippedLeft = left.length > maxLeft ? `${left.slice(0, Math.max(1, maxLeft - 2))}..` : left;
  const spaces = Math.max(1, cols - clippedLeft.length - cleanRight.length);
  return `${clippedLeft}${' '.repeat(spaces)}${cleanRight}`;
}

function centerText(text: string, cols: number): string {
  if (text.length >= cols) return text.slice(0, cols);
  const pad = Math.floor((cols - text.length) / 2);
  return `${' '.repeat(pad)}${text}`;
}

/**
 * Renders HTML document for browser / thermal window preview & printing (58mm / 80mm).
 */
export function renderReceiptHtml(model: ReceiptModel, width: ReceiptPaperWidth = '80mm'): string {
  const formattedTime = new Date(model.timestampIso).toLocaleString('id-ID', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });

  const typeLabel =
    model.orderType === 'dine_in' && model.dineInTable
      ? `${ORDER_TYPE_LABELS[model.orderType]} (${escapeHtml(model.dineInTable)})`
      : ORDER_TYPE_LABELS[model.orderType];

  const sessionsHtml = model.sessions
    .map((s) => {
      const breakdownHtml = s.rateBreakdown
        .map(
          (rb) =>
            `<div class="subline"><span>• ${escapeHtml(rb.label)} (${rb.minutes} mnt)</span><span>${formatRupiah(rb.amount)}</span></div>`
        )
        .join('');
      return `
      <div class="row">
        <div class="line bold">
          <span>Sesi Meja ${escapeHtml(s.tableCode)}${s.billedMinutes ? ` (${s.billedMinutes} mnt)` : ''}</span>
          <span>${formatRupiah(s.amount)}</span>
        </div>
        ${breakdownHtml}
      </div>`;
    })
    .join('');

  const itemsHtml = model.items
    .map((it) => {
      const isVoid = it.status === 'void';
      return `
      <div class="row ${isVoid ? 'void' : ''}">
        <div class="name">${escapeHtml(it.name)}${isVoid ? ' [BATAL]' : ''}</div>
        <div class="line">
          <span>${it.qty} x ${formatRupiah(it.unitPrice)}</span>
          <span>${formatRupiah(it.lineTotal)}</span>
        </div>
      </div>`;
    })
    .join('');

  const taxesHtml =
    model.taxBreakdown.length > 0
      ? model.taxBreakdown
          .filter((tb) => tb.tax > 0)
          .map(
            (tb) =>
              `<div class="line"><span>${escapeHtml(TAX_CATEGORY_LABELS[tb.category] ?? `PBJT ${tb.category}`)} (${(tb.taxRateBps / 100).toFixed(0)}%)</span><span>${formatRupiah(tb.tax)}</span></div>`
          )
          .join('')
      : `<div class="line"><span>PBJT</span><span>${formatRupiah(model.tax)}</span></div>`;

  const paymentsHtml = model.payments
    .map(
      (pm) =>
        `<div class="line"><span>Bayar (${escapeHtml(String(pm.method).toUpperCase())})</span><span>${formatRupiah(pm.amount)}</span></div>`
    )
    .join('');

  return `<!doctype html>
<html lang="id">
<head>
  <meta charset="UTF-8" />
  <title>Struk #${escapeHtml(model.orderCode)}</title>
  <style>
    @page { size: ${width} auto; margin: 3mm; }
    body {
      width: ${width};
      margin: 0 auto;
      padding: 8px;
      font-family: 'Courier New', monospace;
      font-size: ${width === '58mm' ? '11px' : '12px'};
      color: #111;
    }
    .center { text-align: center; }
    .bold { font-weight: 700; }
    .hr { border-top: 1px dashed #333; margin: 7px 0; }
    .row { margin-bottom: 5px; }
    .void { text-decoration: line-through; color: #666; }
    .line, .subline { display: flex; justify-content: space-between; gap: 8px; }
    .subline { font-size: 10px; color: #444; padding-left: 6px; }
    .total { font-size: 14px; font-weight: 700; margin-top: 4px; }
    .badge { display: inline-block; border: 1px solid #111; padding: 2px 6px; margin-top: 4px; font-size: 10px; font-weight: 700; }
    .small { font-size: 10px; color: #333; word-break: break-all; }
  </style>
</head>
<body>
  <div class="center">
    <div class="bold" style="font-size:14px;">${escapeHtml(model.storeName.toUpperCase())}</div>
    <div>${escapeHtml(model.storeAddress)}</div>
    <div>#${escapeHtml(model.orderCode)} · ${escapeHtml(formattedTime)}</div>
    ${model.cashierName ? `<div>Kasir: ${escapeHtml(model.cashierName)}</div>` : ''}
    ${model.isOfflineUnsynced ? `<div class="badge">BELUM TERSINKRON</div>` : ''}
    ${model.isReprint ? `<div class="badge">CETAK ULANG</div>` : ''}
  </div>
  <div class="hr"></div>
  <div>Tipe: ${typeLabel}</div>
  <div class="hr"></div>
  ${sessionsHtml}
  ${itemsHtml}
  <div class="hr"></div>
  <div class="line"><span>Subtotal</span><span>${formatRupiah(model.subtotal)}</span></div>
  ${model.discount > 0 ? `<div class="line"><span>Diskon${model.discountReason ? ` (${escapeHtml(model.discountReason)})` : ''}</span><span>-${formatRupiah(model.discount)}</span></div>` : ''}
  ${model.service > 0 ? `<div class="line"><span>Service Charge</span><span>${formatRupiah(model.service)}</span></div>` : ''}
  ${taxesHtml}
  <div class="line total"><span>TOTAL</span><span>${formatRupiah(model.total)}</span></div>
  <div class="hr"></div>
  ${paymentsHtml}
  ${model.changeAmount > 0 ? `<div class="line bold"><span>Kembalian</span><span>${formatRupiah(model.changeAmount)}</span></div>` : ''}
  <div class="hr"></div>
  <div class="center small">
    <div>Struk Digital (QR):</div>
    <div>${escapeHtml(model.receiptUrl)}</div>
    <div style="margin-top:6px;">Terima kasih telah berkunjung!</div>
  </div>
</body>
</html>`;
}

/**
 * Generates plain fixed-width text lines (32 chars for 58mm, 48 chars for 80mm — TDD §8.3)
 * and wraps them in standard ESC/POS commands including QR code & partial cut.
 */
export function renderReceiptTextLines(
  model: ReceiptModel,
  width: ReceiptPaperWidth = '80mm'
): string[] {
  const cols = width === '58mm' ? 32 : 48;
  const sep = '-'.repeat(cols);
  const lines: string[] = [];

  lines.push(centerText(model.storeName.toUpperCase(), cols));
  lines.push(centerText(model.storeAddress, cols));
  lines.push(centerText(`#${model.orderCode}`, cols));
  if (model.cashierName) {
    lines.push(centerText(`Kasir: ${model.cashierName}`, cols));
  }
  if (model.isOfflineUnsynced) {
    lines.push(centerText('[BELUM TERSINKRON]', cols));
  }
  if (model.isReprint) {
    lines.push(centerText('[CETAK ULANG]', cols));
  }
  lines.push(sep);
  lines.push(
    formatLineColumns(
      'Tipe',
      model.dineInTable
        ? `${ORDER_TYPE_LABELS[model.orderType]} (${model.dineInTable})`
        : ORDER_TYPE_LABELS[model.orderType],
      cols
    )
  );
  lines.push(sep);

  for (const s of model.sessions) {
    lines.push(formatLineColumns(`Meja ${s.tableCode}`, formatRupiah(s.amount), cols));
    for (const rb of s.rateBreakdown) {
      lines.push(formatLineColumns(`  ${rb.label} (${rb.minutes}m)`, formatRupiah(rb.amount), cols));
    }
  }

  for (const it of model.items) {
    if (it.status === 'void') continue;
    lines.push(it.name.slice(0, cols));
    lines.push(
      formatLineColumns(`  ${it.qty} x ${formatRupiah(it.unitPrice)}`, formatRupiah(it.lineTotal), cols)
    );
  }

  lines.push(sep);
  lines.push(formatLineColumns('Subtotal', formatRupiah(model.subtotal), cols));
  if (model.discount > 0) {
    lines.push(formatLineColumns('Diskon', `-${formatRupiah(model.discount)}`, cols));
  }
  if (model.service > 0) {
    lines.push(formatLineColumns('Service', formatRupiah(model.service), cols));
  }
  if (model.taxBreakdown.length > 0) {
    for (const tb of model.taxBreakdown) {
      if (tb.tax > 0) {
        lines.push(
          formatLineColumns(
            TAX_CATEGORY_LABELS[tb.category] ?? `PBJT ${tb.category}`,
            formatRupiah(tb.tax),
            cols
          )
        );
      }
    }
  } else {
    lines.push(formatLineColumns('PBJT', formatRupiah(model.tax), cols));
  }
  lines.push(formatLineColumns('TOTAL', formatRupiah(model.total), cols));
  lines.push(sep);

  for (const pm of model.payments) {
    lines.push(
      formatLineColumns(`Bayar (${String(pm.method).toUpperCase()})`, formatRupiah(pm.amount), cols)
    );
  }
  if (model.changeAmount > 0) {
    lines.push(formatLineColumns('Kembalian', formatRupiah(model.changeAmount), cols));
  }
  lines.push(sep);
  lines.push(centerText('Struk Digital:', cols));
  lines.push(centerText(model.receiptUrl, cols));

  return lines;
}

export interface EscPosRenderOptions {
  /**
   * Appends ESC p 0 25 250 (0x1B 0x70 0x00 0x19 0xFA) pulse to kick open the RJ-11 cash drawer.
   * When omitted, automatically triggers if the receipt contains a cash payment and is not a reprint.
   */
  openCashDrawer?: boolean;
}

/** Standard ESC/POS RJ-11 cash drawer kick pulse (pin 2, 50ms on, 500ms off). */
export const ESC_POS_CASH_DRAWER_KICK = new Uint8Array([0x1b, 0x70, 0x00, 0x19, 0xfa]);

export function renderReceiptEscPos(
  model: ReceiptModel,
  width: ReceiptPaperWidth = '80mm',
  options: EscPosRenderOptions = {}
): Uint8Array {
  const encoder = new TextEncoder();
  const textBody = `${renderReceiptTextLines(model, width).join('\n')}\n\n`;
  const bodyBytes = encoder.encode(textBody);
  const urlBytes = encoder.encode(model.receiptUrl);
  const storeLen = urlBytes.length + 3;
  const pL = storeLen & 0xff;
  const pH = (storeLen >> 8) & 0xff;

  const hasCashPayment = model.payments.some((pm) => pm.method === 'cash');
  const shouldKickDrawer =
    options.openCashDrawer !== undefined
      ? options.openCashDrawer
      : hasCashPayment && !model.isReprint;

  // ESC @ (init), text body, GS ( k QR store + print, feed & partial cut GS V 66 0, optional cash drawer kick
  const init = new Uint8Array([0x1b, 0x40]);
  const qrModel = new Uint8Array([0x1d, 0x28, 0x6b, 0x04, 0x00, 0x31, 0x41, 0x32, 0x00]);
  const qrSize = new Uint8Array([0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x43, 0x05]);
  const qrStoreHeader = new Uint8Array([0x1d, 0x28, 0x6b, pL, pH, 0x31, 0x50, 0x30]);
  const qrPrint = new Uint8Array([0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x51, 0x30]);
  const cut = new Uint8Array([0x0a, 0x0a, 0x1d, 0x56, 0x42, 0x00]);
  const chunks: Uint8Array[] = [
    init,
    bodyBytes,
    qrModel,
    qrSize,
    qrStoreHeader,
    urlBytes,
    qrPrint,
    ...(shouldKickDrawer ? [ESC_POS_CASH_DRAWER_KICK] : []),
    cut,
  ];

  const totalLen = chunks.reduce((sum, ch) => sum + ch.length, 0);
  const out = new Uint8Array(totalLen);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

// =========================================================================
// Printer Adapters (TDD §8.3: ScreenPreview, QzTrayPrinter, NetworkPrinter)
// =========================================================================

export interface ThermalPrinterAdapter {
  readonly name: 'ScreenPreview' | 'QzTrayPrinter' | 'NetworkPrinter';
  print(
    model: ReceiptModel,
    width?: ReceiptPaperWidth,
    options?: EscPosRenderOptions
  ): Promise<void>;
}

export interface QzTrayGlobal {
  websocket?: {
    isActive: () => boolean;
    connect: () => Promise<void>;
  };
  printers?: {
    find?: (query?: string) => Promise<string | string[]>;
    getDefault?: () => Promise<string>;
  };
  configs?: {
    create: (printer: string, options?: Record<string, unknown>) => unknown;
  };
  print?: (
    config: unknown,
    data: Array<{ type: 'raw'; format: 'base64'; flavor?: 'plain'; data: string }>
  ) => Promise<void>;
}

export function encodeBytesBase64(bytes: Uint8Array): string {
  if (typeof btoa === 'function') {
    let binary = '';
    for (let i = 0; i < bytes.length; i++) {
      binary += String.fromCharCode(bytes[i]!);
    }
    return btoa(binary);
  }
  return Buffer.from(bytes).toString('base64');
}

export function isQzTrayAvailable(): boolean {
  const qz = (globalThis as { qz?: QzTrayGlobal }).qz;
  return Boolean(qz?.websocket && qz?.configs && qz?.print);
}

export async function listAvailableQzPrinters(): Promise<string[]> {
  const qz = (globalThis as { qz?: QzTrayGlobal }).qz;
  if (!qz?.websocket || !qz.printers?.find) {
    throw new Error('Aplikasi QZ Tray belum terdeteksi di perangkat ini.');
  }
  if (!qz.websocket.isActive()) {
    await qz.websocket.connect();
  }
  const found = await qz.printers.find();
  return Array.isArray(found) ? found : found ? [found] : [];
}

export class QzTrayPrinter implements ThermalPrinterAdapter {
  readonly name = 'QzTrayPrinter' as const;
  constructor(
    private readonly printerName = 'POS-Thermal',
    private readonly transport?: (printer: string, bytes: Uint8Array) => Promise<void>
  ) {}

  async print(
    model: ReceiptModel,
    width: ReceiptPaperWidth = '80mm',
    options?: EscPosRenderOptions
  ): Promise<void> {
    const bytes = renderReceiptEscPos(model, width, options);
    if (this.transport) {
      await this.transport(this.printerName, bytes);
      return;
    }

    const qz = (globalThis as { qz?: QzTrayGlobal }).qz;
    if (!qz?.websocket || !qz.configs || !qz.print) {
      throw new Error(
        'Aplikasi QZ Tray belum terdeteksi di perangkat ini. Pastikan QZ Tray sudah berjalan atau ganti mode printer di Pengaturan Perangkat.'
      );
    }
    if (!qz.websocket.isActive()) {
      await qz.websocket.connect();
    }

    const requested = this.printerName.trim();
    let targetPrinter = requested || 'POS-Thermal';
    if (requested && qz.printers?.find) {
      const found = await qz.printers.find(requested);
      const resolved = Array.isArray(found) ? found[0] : found;
      if (resolved) targetPrinter = resolved;
    } else if (!requested && qz.printers?.getDefault) {
      const def = await qz.printers.getDefault();
      if (def) targetPrinter = def;
    }

    const cfg = qz.configs.create(targetPrinter);
    await qz.print(cfg, [
      {
        type: 'raw',
        format: 'base64',
        flavor: 'plain',
        data: encodeBytesBase64(bytes),
      },
    ]);
  }
}

export type NetworkPrintTransport = (
  url: string,
  init: { method: string; headers: Record<string, string>; body: Uint8Array }
) => Promise<unknown>;

export function isValidPrinterBridgeUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export class NetworkPrinter implements ThermalPrinterAdapter {
  readonly name = 'NetworkPrinter' as const;
  constructor(
    private readonly bridgeEndpoint = 'http://127.0.0.1:9100/print',
    private readonly fetcher: NetworkPrintTransport = (url, init) =>
      fetch(url, {
        method: init.method,
        headers: init.headers,
        body: init.body as never,
        signal: AbortSignal.timeout(5_000),
      })
  ) {}

  async print(
    model: ReceiptModel,
    width: ReceiptPaperWidth = '80mm',
    options?: EscPosRenderOptions
  ): Promise<void> {
    if (!isValidPrinterBridgeUrl(this.bridgeEndpoint)) {
      throw new Error('Alamat URL jembatan printer tidak valid (harus diawali http:// atau https://).');
    }
    const bytes = renderReceiptEscPos(model, width, options);
    let res: unknown;
    try {
      res = await this.fetcher(this.bridgeEndpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/octet-stream' },
        body: bytes,
      });
    } catch (err) {
      const detail = err instanceof Error ? err.message : 'koneksi ditolak';
      throw new Error(
        `Tidak dapat menghubungi jembatan printer di ${this.bridgeEndpoint} (${detail}). Pastikan layanan jembatan aktif dan origin diizinkan.`
      );
    }

    if (res && typeof res === 'object' && 'ok' in res && !(res as { ok: boolean }).ok) {
      const status = 'status' in res ? String((res as { status: unknown }).status) : 'gagal';
      throw new Error(
        `Jembatan printer menolak permintaan cetak (HTTP ${status}) di ${this.bridgeEndpoint}.`
      );
    }
  }
}
