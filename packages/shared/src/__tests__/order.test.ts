import { describe, expect, it } from 'vitest';
import { calculateOrderTotals, settlePayments, type OrderLineInput, type TaxConfig } from '../order.js';
import { calculateMarginPercent, calculateRecipeHpp, calculateWeightedAvgCost } from '../hpp.js';
import { calculateExpectedShiftCash, canTransitionOrderStatus } from '../state.js';
import { can } from '../auth.js';
import { SyncPushRequestSchema } from '../schemas.js';

const DEFAULT_TAX: TaxConfig = {
  serviceChargeBps: 500, // 5%
  taxRatesBps: { fnb: 1000, hiburan: 1000, hiburan_khusus: 1000 },
};

const DIFF_TAX: TaxConfig = {
  serviceChargeBps: 500,
  taxRatesBps: { fnb: 1000, hiburan: 1500, hiburan_khusus: 0 },
};

describe('calculateOrderTotals & settlePayments (TDD 7.4 mandatory total cases)', () => {
  it('1. single tax category', () => {
    const lines: OrderLineInput[] = [
      { id: '1', qty: 2, unitPrice: 25_000, taxCategory: 'fnb', status: 'active' },
    ];
    const res = calculateOrderTotals(lines, 0, DEFAULT_TAX);
    // subtotal 50,000; service 2,500; tax 10% of 52,500 = 5,250; total = 57,750
    expect(res.subtotal).toBe(50_000);
    expect(res.service).toBe(2_500);
    expect(res.tax).toBe(5_250);
    expect(res.total).toBe(57_750);
    expect(res.taxBreakdown).toHaveLength(1);
  });

  it('2. two categories with same tax rate', () => {
    const lines: OrderLineInput[] = [
      { id: '1', qty: 1, unitPrice: 40_000, taxCategory: 'fnb', status: 'active' },
      { id: '2', qty: 1, unitPrice: 60_000, taxCategory: 'hiburan', status: 'active' },
    ];
    const res = calculateOrderTotals(lines, 0, DEFAULT_TAX);
    expect(res.subtotal).toBe(100_000);
    expect(res.service).toBe(5_000);
    expect(res.tax).toBe(10_500);
    expect(res.total).toBe(115_500);
    expect(res.taxBreakdown).toHaveLength(2);
  });

  it('3. two categories with different tax rates (fnb 10% vs hiburan 15%)', () => {
    const lines: OrderLineInput[] = [
      { id: '1', qty: 1, unitPrice: 40_000, taxCategory: 'fnb', status: 'active' },
      { id: '2', qty: 1, unitPrice: 60_000, taxCategory: 'hiburan', status: 'active' },
    ];
    const res = calculateOrderTotals(lines, 0, DIFF_TAX);
    // fnb: base 40k, svc 2k, tax 10%*(42k)=4.2k
    // hiburan: base 60k, svc 3k, tax 15%*(63k)=9.45k
    expect(res.service).toBe(5_000);
    expect(res.tax).toBe(13_650);
    expect(res.total).toBe(118_650);
  });

  it('4. indivisible discount uses largest remainder method and sums exactly to discount', () => {
    // 3 equal categories of 10,000 each, discount 100 -> 33.333... each -> 34 + 33 + 33 = 100
    const lines: OrderLineInput[] = [
      { id: '1', qty: 1, unitPrice: 10_000, taxCategory: 'fnb', status: 'active' },
      { id: '2', qty: 1, unitPrice: 10_000, taxCategory: 'hiburan', status: 'active' },
      { id: '3', qty: 1, unitPrice: 10_000, taxCategory: 'hiburan_khusus', status: 'active' },
    ];
    const res = calculateOrderTotals(lines, 100, DEFAULT_TAX);
    const allocatedSum = res.taxBreakdown.reduce((s, b) => s + b.allocatedDiscount, 0);
    expect(allocatedSum).toBe(100);
    expect(res.total).toBe(res.subtotal - res.discount + res.service + res.tax);
  });

  it('5. discount equals subtotal yields total 0', () => {
    const lines: OrderLineInput[] = [
      { id: '1', qty: 1, unitPrice: 30_000, taxCategory: 'fnb', status: 'active' },
    ];
    const res = calculateOrderTotals(lines, 30_000, DEFAULT_TAX);
    expect(res.total).toBe(0);
    expect(res.service).toBe(0);
    expect(res.tax).toBe(0);
  });

  it('6. rejects discount exceeding subtotal', () => {
    const lines: OrderLineInput[] = [
      { id: '1', qty: 1, unitPrice: 20_000, taxCategory: 'fnb', status: 'active' },
    ];
    expect(() => calculateOrderTotals(lines, 25_000, DEFAULT_TAX)).toThrow(
      /DISCOUNT_EXCEEDS_SUBTOTAL/
    );
  });

  it('7. 0% service and 0% tax rates', () => {
    const zeroTax: TaxConfig = {
      serviceChargeBps: 0,
      taxRatesBps: { fnb: 0, hiburan: 0, hiburan_khusus: 0 },
    };
    const lines: OrderLineInput[] = [
      { id: '1', qty: 2, unitPrice: 15_000, taxCategory: 'fnb', status: 'active' },
    ];
    const res = calculateOrderTotals(lines, 5_000, zeroTax);
    expect(res.service).toBe(0);
    expect(res.tax).toBe(0);
    expect(res.total).toBe(25_000);
  });

  it('8. table-session-only order', () => {
    const lines: OrderLineInput[] = [
      { id: 'ses-1', qty: 1, unitPrice: 85_000, taxCategory: 'hiburan', status: 'active' },
    ];
    const res = calculateOrderTotals(lines, 0, DIFF_TAX);
    expect(res.taxBreakdown).toHaveLength(1);
    expect(res.taxBreakdown[0]?.category).toBe('hiburan');
    expect(res.service).toBe(4_250);
    expect(res.tax).toBe(13_388); // round(89250 * 0.15) = round(13387.5) = 13388
    expect(res.total).toBe(102_638);
  });

  it('9. voided items are excluded from subtotal and discount allocation', () => {
    const lines: OrderLineInput[] = [
      { id: '1', qty: 1, unitPrice: 30_000, taxCategory: 'fnb', status: 'active' },
      { id: '2', qty: 1, unitPrice: 50_000, taxCategory: 'hiburan', status: 'void' },
    ];
    const res = calculateOrderTotals(lines, 5_000, DEFAULT_TAX);
    expect(res.subtotal).toBe(30_000);
    expect(res.taxBreakdown).toHaveLength(1);
    expect(res.taxBreakdown[0]?.allocatedDiscount).toBe(5_000);
  });

  it('10. rejects fractional prices', () => {
    const lines: OrderLineInput[] = [
      { id: '1', qty: 1, unitPrice: 28_000.5, taxCategory: 'fnb', status: 'active' },
    ];
    expect(() => calculateOrderTotals(lines, 0, DEFAULT_TAX)).toThrow(
      /FRACTIONAL_OR_INVALID_MONEY/
    );
  });

  it('11. split payments and cash change calculation', () => {
    const settled = settlePayments(115_500, [
      { method: 'qris', amount: 50_000 },
      { method: 'cash', amount: 65_500, tendered: 100_000 },
    ]);
    expect(settled.isSettled).toBe(true);
    expect(settled.remainingDue).toBe(0);
    expect(settled.changeAmount).toBe(34_500);
  });
});

describe('HPP, State Machine, RBAC & Schemas', () => {
  it('treats negative existing stock as 0 in weighted average HPP (PRD 8.3)', () => {
    const avg = calculateWeightedAvgCost(-200, 15_000, 1000, 22_000);
    expect(avg).toBe(22_000);
    const avgPos = calculateWeightedAvgCost(1000, 18_000, 1000, 22_000);
    expect(avgPos).toBe(20_000);
  });

  it('computes recipe HPP and margin percent', () => {
    const hpp = calculateRecipeHpp([
      { qty: 18, avgCostPer1000: 280_000 }, // 5040
      { qty: 150, avgCostPer1000: 20_000 }, // 3000
    ]);
    expect(hpp).toBe(8_040);
    expect(calculateMarginPercent(28_000, hpp)).toBeCloseTo(71.285, 2);
  });

  it('enforces order status transitions and expected shift cash', () => {
    expect(canTransitionOrderStatus('open', 'paid')).toBe(true);
    expect(canTransitionOrderStatus('paid', 'void')).toBe(true);
    expect(canTransitionOrderStatus('void', 'paid')).toBe(false);
    expect(
      calculateExpectedShiftCash({
        openingCash: 500_000,
        appliedCashPayments: 1_200_000,
        cashVoidRefunds: 50_000,
      })
    ).toBe(1_650_000);
  });

  it('enforces RBAC permissions', () => {
    expect(can('owner', 'admin:users_settings')).toBe(true);
    expect(can('manager', 'admin:users_settings')).toBe(false);
    expect(can('manager', 'admin:devices')).toBe(true);
    expect(can('cashier', 'pos:operate')).toBe(true);
    expect(can('cashier', 'pos:void_paid_order')).toBe(false);
  });

  it('validates sync push request schema with Zod', () => {
    const parsed = SyncPushRequestSchema.safeParse({
      deviceId: '11111111-1111-4111-8111-111111111111',
      deviceTime: '2026-11-29T10:15:00.000Z',
      commands: [
        {
          mutationId: '22222222-2222-4222-8222-222222222222',
          deviceId: '11111111-1111-4111-8111-111111111111',
          seq: 1,
          type: 'order.create',
          actorUserId: '33333333-3333-4333-8333-333333333333',
          actorProof: 'proof-token',
          createdAt: '2026-11-29T10:14:55.000Z',
          payload: { orderId: '44444444-4444-4444-8444-444444444444' },
        },
      ],
    });
    expect(parsed.success).toBe(true);
  });
});
