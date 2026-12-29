import { describe, expect, it } from 'vitest';
import {
  classifyMenuStation,
  MockNotifier,
  MockPaymentProvider,
  MockTableLightController,
  NetworkPrinter,
  QzTrayPrinter,
  renderCheckerTicketEscPos,
  renderCheckerTicketHtml,
  renderCheckerTicketTextLines,
  renderReceiptEscPos,
  renderReceiptHtml,
  renderReceiptTextLines,
  type ReceiptModel,
} from '../index.js';

function createSampleReceipt(overrides: Partial<ReceiptModel> = {}): ReceiptModel {
  return {
    storeName: 'Coffee & Cue Makassar',
    storeAddress: 'Jl. Boulevard No. 88, Panakkukang',
    orderId: '00000000-0000-4000-8000-000000009911',
    orderCode: '009911',
    receiptToken: 'rcpt-demo-9911',
    receiptUrl: 'http://localhost:5177/r/rcpt-demo-9911',
    orderType: 'table_play',
    dineInTable: 'B1',
    cashierName: 'Sari Dewi',
    timestampIso: '2026-12-22T11:30:00.000Z',
    sessions: [
      {
        tableCode: 'B1',
        startedAt: '2026-12-22T10:00:00.000Z',
        endedAt: '2026-12-22T11:30:00.000Z',
        billedMinutes: 90,
        amount: 95000,
        rateBreakdown: [
          { label: 'Siang Regular', minutes: 60, amount: 50000 },
          { label: 'Malam Peak', minutes: 30, amount: 45000 },
        ],
      },
    ],
    items: [
      {
        name: 'Kopi Susu Gula Aren',
        qty: 2,
        unitPrice: 28000,
        lineTotal: 56000,
        status: 'active',
      },
      {
        name: 'French Fries Truffle',
        qty: 1,
        unitPrice: 32000,
        lineTotal: 32000,
        status: 'void',
        voidReason: 'Salah input',
      },
    ],
    subtotal: 151000,
    discount: 10000,
    discountReason: 'Promo Member',
    service: 7050,
    tax: 14805,
    total: 162855,
    taxBreakdown: [
      {
        category: 'fnb',
        subtotal: 56000,
        allocatedDiscount: 3709,
        base: 52291,
        service: 2615,
        taxRateBps: 1000,
        tax: 5491,
        total: 60397,
      },
      {
        category: 'hiburan',
        subtotal: 95000,
        allocatedDiscount: 6291,
        base: 88709,
        service: 4435,
        taxRateBps: 1000,
        tax: 9314,
        total: 102458,
      },
    ],
    payments: [{ method: 'cash', amount: 162855, tendered: 200000 }],
    changeAmount: 37145,
    isOfflineUnsynced: false,
    isReprint: false,
    ...overrides,
  };
}

describe('TDD §8.3 Receipt Pipeline & §8.4 Stage 2-3 Mock Contracts', () => {
  it('renders 58mm (32 cols) and 80mm (48 cols) fixed-width text lines within column bounds', () => {
    const model = createSampleReceipt({ isOfflineUnsynced: true, isReprint: true });

    const lines58 = renderReceiptTextLines(model, '58mm');
    const lines80 = renderReceiptTextLines(model, '80mm');

    for (const line of lines58) {
      expect(line.length).toBeLessThanOrEqual(32);
    }
    for (const line of lines80) {
      expect(line.length).toBeLessThanOrEqual(48);
    }

    const joined80 = lines80.join('\n');
    expect(joined80).toContain('[BELUM TERSINKRON]');
    expect(joined80).toContain('[CETAK ULANG]');
    expect(joined80).toContain('Siang Regular (60m)');
    expect(joined80).toContain('Malam Peak (30m)');
    expect(joined80).toContain('PBJT F&B');
    expect(joined80).toContain('PBJT Hiburan');
    expect(joined80).not.toContain('French Fries Truffle');
  });

  it('renders HTML thermal document with rate breakdown, multi-category PBJT, void strikethrough & badges', () => {
    const html = renderReceiptHtml(
      createSampleReceipt({ isOfflineUnsynced: true, isReprint: true }),
      '58mm'
    );

    expect(html).toContain('width: 58mm;');
    expect(html).toContain('BELUM TERSINKRON');
    expect(html).toContain('CETAK ULANG');
    expect(html).toContain('Siang Regular (60 mnt)');
    expect(html).toContain('French Fries Truffle [BATAL]');
    expect(html).toContain('PBJT F&amp;B (10%)');
    expect(html).toContain('PBJT Hiburan (10%)');
    expect(html).toContain('http://localhost:5177/r/rcpt-demo-9911');
  });

  it('encodes ESC/POS bytes with ESC @ header, QR payload, partial cut, and dispatches via QzTray & Network adapters', async () => {
    const model = createSampleReceipt();
    const bytes = renderReceiptEscPos(model, '80mm');

    expect(bytes[0]).toBe(0x1b);
    expect(bytes[1]).toBe(0x40);
    // Partial cut GS V 66 0 at tail
    expect(Array.from(bytes.slice(-4))).toEqual([0x1d, 0x56, 0x42, 0x00]);

    const decoded = new TextDecoder().decode(bytes);
    expect(decoded).toContain(model.receiptUrl);

    let qzDispatched: { printer: string; len: number } | null = null;
    const qz = new QzTrayPrinter('EPSON-TM-T82', async (printer, payload) => {
      qzDispatched = { printer, len: payload.byteLength };
    });
    await qz.print(model, '80mm');
    expect(qzDispatched).toEqual({ printer: 'EPSON-TM-T82', len: bytes.byteLength });

    const netCalls: Array<{ url: string; contentType: string | undefined; len: number }> = [];
    const net = new NetworkPrinter('http://127.0.0.1:9100/print', async (url, init) => {
      netCalls.push({
        url,
        contentType: init.headers['Content-Type'],
        len: init.body.byteLength,
      });
      return { ok: true };
    });
    await net.print(model, '58mm');
    expect(netCalls[0]?.url).toBe('http://127.0.0.1:9100/print');
    expect(netCalls[0]?.contentType).toBe('application/octet-stream');
    expect(netCalls[0]?.len).toBeGreaterThan(100);
  });

  it('executes deterministic Stage 2-3 mock integrations (PaymentProvider, Notifier, TableLightController)', async () => {
    const payment = new MockPaymentProvider();
    const charge = await payment.createQrisCharge({
      orderId: '12345678-0000-4000-8000-000000000001',
      amount: 75000,
    });
    expect(charge.status).toBe('pending');
    expect(await payment.getChargeStatus(charge.providerRef)).toBe('pending');
    payment.markPaid(charge.providerRef);
    expect(await payment.getChargeStatus(charge.providerRef)).toBe('paid');

    const notifier = new MockNotifier();
    const msg = await notifier.send({
      channel: 'whatsapp',
      to: '+628123456789',
      body: 'Rekap harian Coffee & Cue',
    });
    expect(msg.delivered).toBe(true);
    expect(notifier.sentMessages).toHaveLength(1);

    const lights = new MockTableLightController();
    expect(await lights.getRelayState('relay-b1')).toBe(false);
    await lights.setRelayState('relay-b1', true);
    expect(await lights.getRelayState('relay-b1')).toBe(true);
    expect(lights.history).toHaveLength(1);
  });

  it('uses pure ASCII clipping (no Unicode ellipsis) and appends ESC p cash drawer kick for cash orders', () => {
    const longItemModel = createSampleReceipt({
      items: [
        {
          name: 'Signature Velvet Caramel Macchiato Extra Large Ice',
          qty: 1,
          unitPrice: 45000,
          lineTotal: 45000,
          status: 'active',
        },
      ],
    });
    const lines58 = renderReceiptTextLines(longItemModel, '58mm');
    for (const line of lines58) {
      expect(line.length).toBeLessThanOrEqual(32);
      expect(line).not.toContain('…');
    }

    const bytesWithKick = renderReceiptEscPos(longItemModel, '80mm');
    // Partial cut remains at tail, preceded by ESC p 0 25 250 (0x1B 0x70 0x00 0x19 0xFA) for cash payment
    expect(Array.from(bytesWithKick.slice(-4))).toEqual([0x1d, 0x56, 0x42, 0x00]);
    expect(Array.from(bytesWithKick.slice(-11, -6))).toEqual([0x1b, 0x70, 0x00, 0x19, 0xfa]);

    const bytesNoKick = renderReceiptEscPos(longItemModel, '80mm', { openCashDrawer: false });
    expect(Array.from(bytesNoKick.slice(-4))).toEqual([0x1d, 0x56, 0x42, 0x00]);
    expect(Array.from(bytesNoKick.slice(-11, -6))).not.toEqual([0x1b, 0x70, 0x00, 0x19, 0xfa]);
  });

  it('drives global window.qz WebSocket raw base64 printing and enforces valid HTTP(S) bridge URLs', async () => {
    const model = createSampleReceipt();
    const g = globalThis as { qz?: unknown };
    const prevQz = g.qz;
    try {
      g.qz = undefined;
      const missingQz = new QzTrayPrinter('EPSON-TM-T82X');
      await expect(missingQz.print(model, '80mm')).rejects.toThrow(/QZ Tray belum terdeteksi/);

      let connected = false;
      const printedPayloads: Array<{ cfg: unknown; data: string }> = [];
      g.qz = {
        websocket: {
          isActive: () => connected,
          connect: async () => {
            connected = true;
          },
        },
        printers: {
          find: async (q?: string) => `${q}-RESOLVED`,
        },
        configs: {
          create: (printer: string) => ({ printer }),
        },
        print: async (cfg: unknown, items: Array<{ data: string }>) => {
          printedPayloads.push({ cfg, data: items[0]?.data ?? '' });
        },
      };

      const realQz = new QzTrayPrinter('EPSON-TM-T82X');
      await realQz.print(model, '80mm');
      expect(connected).toBe(true);
      expect(printedPayloads).toHaveLength(1);
      expect(printedPayloads[0]?.cfg).toEqual({ printer: 'EPSON-TM-T82X-RESOLVED' });
      expect((printedPayloads[0]?.data.length ?? 0) > 100).toBe(true);
    } finally {
      g.qz = prevQz;
    }

    const badUrlPrinter = new NetworkPrinter('javascript:alert(1)');
    await expect(badUrlPrinter.print(model, '80mm')).rejects.toThrow(/URL jembatan printer tidak valid/);

    const errStatusPrinter = new NetworkPrinter('http://127.0.0.1:9100/print', async () => ({
      ok: false,
      status: 502,
    }));
    await expect(errStatusPrinter.print(model, '80mm')).rejects.toThrow(/HTTP 502/);
  });

  it('renders kitchen/bar checker ticket grouped by station without prices or cash-drawer kick and escapes HTML', async () => {
    expect(classifyMenuStation('Kopi Signature')).toBe('bar');
    expect(classifyMenuStation('Non-Kopi')).toBe('bar');
    expect(classifyMenuStation('Makanan')).toBe('kitchen');
    expect(classifyMenuStation('Cemilan')).toBe('kitchen');

    const checker = {
      storeName: 'Coffee & Cue Makassar',
      orderCode: '004411',
      orderType: 'dine_in' as const,
      tableLabel: 'Meja 07',
      cashierName: 'Raka',
      timestampIso: '2026-06-12T06:30:00.000Z',
      items: [
        { name: 'Palm Sugar Latte', qty: 2, category: 'Kopi Signature', note: 'Less ice' },
        {
          name: 'Nasi Goreng <script>alert(1)</script>',
          qty: 1,
          category: 'Makanan',
          note: 'Pedas sedang',
        },
      ],
    };

    const lines = renderCheckerTicketTextLines(checker, '80mm').join('\n');
    expect(lines).toContain('TIKET DAPUR & BAR');
    expect(lines).toContain('[ BAR / MINUMAN ]');
    expect(lines).toContain('[ DAPUR / MAKANAN ]');
    expect(lines).toContain('[ ] 2x Palm Sugar Latte');
    expect(lines).toContain('Catatan: Less ice');
    expect(lines).not.toContain('Rp');

    const html = renderCheckerTicketHtml(checker, '58mm');
    expect(html).toContain('BAR / MINUMAN');
    expect(html).toContain('DAPUR / MAKANAN');
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');

    const bytes = renderCheckerTicketEscPos(checker, '80mm');
    // Must end with partial cut and NOT contain cash drawer kick (ESC p = 0x1b, 0x70)
    expect(Array.from(bytes.slice(-4))).toEqual([0x1d, 0x56, 0x42, 0x00]);
    let hasDrawerKick = false;
    for (let i = 0; i < bytes.length - 1; i++) {
      if (bytes[i] === 0x1b && bytes[i + 1] === 0x70) hasDrawerKick = true;
    }
    expect(hasDrawerKick).toBe(false);

    let sentBytes = 0;
    const net = new NetworkPrinter('http://127.0.0.1:9100/print', async (_url, init) => {
      sentBytes = init.body.byteLength;
      return { ok: true };
    });
    await net.printRaw(html, bytes);
    expect(sentBytes).toBe(bytes.byteLength);
  });
});
