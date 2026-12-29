import { describe, expect, it } from 'vitest';
import {
  computeIdleLockState,
  computePosPruningPlan,
  DEFAULT_OUTLET_SETTINGS,
  DEFAULT_PRINTER_CONFIG,
  type LocalOrder,
  type LocalShift,
  type OutboxMutation,
} from '../db.js';
import {
  PrinterPopupBlockedError,
  resolveConfiguredPrinterAdapter,
  ScreenPreviewPrinter,
} from '../receipt.js';
import { formatRp, newUuid } from '../sync.js';

describe('POS formatting, UUID & outlet settings invariants', () => {
  it('formats Rupiah currency cleanly for positive, zero, and negative values', () => {
    expect(formatRp(0)).toBe('Rp 0');
    expect(formatRp(28_000)).toBe('Rp 28.000');
    expect(formatRp(1_250_500)).toBe('Rp 1.250.500');
    expect(formatRp(-15_000)).toBe('-Rp 15.000');
  });

  it('generates valid unique RFC-4122 v4 UUIDs', () => {
    const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    const ids = new Set(Array.from({ length: 20 }, () => newUuid()));
    expect(ids.size).toBe(20);
    for (const id of ids) {
      expect(uuidRe.test(id)).toBe(true);
    }
  });

  it('keeps default outlet tax/service and receipt settings within valid commercial bounds', () => {
    expect(DEFAULT_OUTLET_SETTINGS.serviceBps).toBe(500);
    expect(DEFAULT_OUTLET_SETTINGS.taxBpsFnb).toBe(1000);
    expect(DEFAULT_OUTLET_SETTINGS.taxBpsHiburan).toBe(1000);
    expect(DEFAULT_OUTLET_SETTINGS.taxBpsHiburanKhusus).toBe(1500);
    expect([58, 80]).toContain(DEFAULT_OUTLET_SETTINGS.receiptWidthMm);
  });

  it('prunes expired applied outbox, paid orders, and old closed shifts while protecting active/pending/carryover records', () => {
    const nowMs = new Date('2026-07-15T12:00:00.000Z').getTime();
    const outbox: OutboxMutation[] = [
      {
        mutationId: 'm-old-applied',
        seq: 1,
        type: 'order.pay',
        actorUserId: 'u1',
        actorName: 'Sari',
        actorProof: 'p1',
        occurredAt: '2026-06-01T10:00:00.000Z',
        skewAtCreationMs: 0,
        payload: { orderId: 'ord-old-paid' },
        status: 'applied',
        createdAt: '2026-06-01T10:00:00.000Z',
      },
      {
        mutationId: 'm-pending-old',
        seq: 2,
        type: 'order.pay',
        actorUserId: 'u1',
        actorName: 'Sari',
        actorProof: 'p2',
        occurredAt: '2026-06-02T10:00:00.000Z',
        skewAtCreationMs: 0,
        payload: { orderId: 'ord-protected-by-pending' },
        status: 'pending',
        createdAt: '2026-06-02T10:00:00.000Z',
      },
    ];

    const shifts: LocalShift[] = [
      {
        id: 'sh-very-old',
        userId: 'u1',
        userName: 'Sari',
        openedAt: '2026-05-01T02:00:00.000Z',
        closedAt: '2026-05-01T10:00:00.000Z',
        openingCash: 100_000,
        closingCash: 250_000,
        closeNote: null,
      },
      {
        id: 'sh-latest-closed',
        userId: 'u1',
        userName: 'Sari',
        openedAt: '2026-06-01T02:00:00.000Z',
        closedAt: '2026-06-01T10:00:00.000Z',
        openingCash: 100_000,
        closingCash: 300_000,
        leftInDrawer: 100_000,
        closeNote: null,
      },
      {
        id: 'sh-open',
        userId: 'u1',
        userName: 'Sari',
        openedAt: '2026-07-15T02:00:00.000Z',
        closedAt: null,
        openingCash: 100_000,
        closingCash: null,
        closeNote: null,
      },
    ];

    const makeOrder = (
      id: string,
      shiftId: string,
      status: LocalOrder['status'],
      createdAt: string
    ): LocalOrder => ({
      id,
      shiftId,
      type: 'dine_in',
      dineInTable: 'T1',
      status,
      items: [],
      subtotal: 28_000,
      discount: 0,
      discountReason: null,
      service: 1_400,
      tax: 2_940,
      total: 32_340,
      taxBreakdown: [],
      payments: [],
      receiptToken: `rcpt_${id}_0123456789012345`,
      createdAt,
      paidAt: status === 'paid' ? createdAt : null,
      voidReason: null,
    });

    const orders: LocalOrder[] = [
      makeOrder('ord-old-paid', 'sh-very-old', 'paid', '2026-05-01T05:00:00.000Z'),
      makeOrder('ord-old-open', 'sh-very-old', 'open', '2026-05-01T06:00:00.000Z'),
      makeOrder('ord-protected-by-pending', 'sh-very-old', 'paid', '2026-05-02T05:00:00.000Z'),
      makeOrder('ord-active-shift', 'sh-open', 'paid', '2026-06-01T05:00:00.000Z'),
    ];

    const plan = computePosPruningPlan({ outbox, shifts, orders }, { nowMs });
    expect(plan.outboxIdsToDelete).toEqual(['m-old-applied']);
    expect(plan.orderIdsToDelete).toEqual(['ord-old-paid']);
    // sh-very-old still has ord-old-open & ord-protected-by-pending so it is NOT deleted yet;
    // sh-latest-closed is protected for K2 carry-over; sh-open is active
    expect(plan.shiftIdsToDelete).toEqual([]);

    // Once no orders remain on sh-very-old, it is pruned while sh-latest-closed stays protected
    const planAfterOrderCleared = computePosPruningPlan(
      { outbox: [], shifts, orders: [] },
      { nowMs }
    );
    expect(planAfterOrderCleared.shiftIdsToDelete).toEqual(['sh-very-old']);
  });

  it('resolves per-device printer adapters and throws PrinterPopupBlockedError when browser blocks window.open', async () => {
    expect(resolveConfiguredPrinterAdapter(DEFAULT_PRINTER_CONFIG).name).toBe('ScreenPreview');
    expect(
      resolveConfiguredPrinterAdapter({ ...DEFAULT_PRINTER_CONFIG, mode: 'network' }).name
    ).toBe('NetworkPrinter');
    expect(resolveConfiguredPrinterAdapter({ ...DEFAULT_PRINTER_CONFIG, mode: 'qz' }).name).toBe(
      'QzTrayPrinter'
    );

    const g = globalThis as { window?: unknown };
    const prevWin = g.window;
    try {
      g.window = { open: () => null };
      const preview = new ScreenPreviewPrinter();
      await expect(
        preview.print({
          storeName: 'Coffee & Cue',
          storeAddress: 'Makassar',
          orderId: '00000000-0000-4000-8000-000000000001',
          orderCode: '000001',
          receiptToken: 'rcpt_popup_test_01234567890123',
          receiptUrl: 'http://localhost:5177/r/rcpt_popup_test_01234567890123',
          orderType: 'takeaway',
          timestampIso: '2026-06-12T06:00:00.000Z',
          sessions: [],
          items: [],
          subtotal: 0,
          discount: 0,
          service: 0,
          tax: 0,
          total: 0,
          taxBreakdown: [],
          payments: [],
          changeAmount: 0,
          isOfflineUnsynced: false,
        })
      ).rejects.toBeInstanceOf(PrinterPopupBlockedError);
    } finally {
      g.window = prevWin;
    }
  });

  it('evaluates POS idle auto-lock states (disabled, active, warning, locked) accurately', () => {
    const base = 1_700_000_000_000;
    expect(computeIdleLockState(base, base + 600_000, 0).status).toBe('disabled');
    expect(computeIdleLockState(base, base + 60_000, 5)).toEqual({
      status: 'active',
      remainingSeconds: 240,
    });
    expect(computeIdleLockState(base, base + 290_000, 5)).toEqual({
      status: 'warning',
      remainingSeconds: 10,
    });
    expect(computeIdleLockState(base, base + 300_000, 5)).toEqual({
      status: 'locked',
      remainingSeconds: 0,
    });
    expect(DEFAULT_OUTLET_SETTINGS.posIdleLockMinutes).toBe(5);
    expect(DEFAULT_PRINTER_CONFIG.autoPrintChecker).toBe(false);
  });
});
