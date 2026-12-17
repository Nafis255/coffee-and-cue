import type { OrderItemStatus, PaymentMethod, TaxCategory } from './enums.js';
import { applyBps, assertNonNegativeInteger } from './money.js';

export interface OrderLineInput {
  id: string;
  qty: number;
  unitPrice: number;
  taxCategory: TaxCategory;
  status: OrderItemStatus;
}

export interface TaxConfig {
  serviceChargeBps: number;
  taxRatesBps: Record<TaxCategory, number>;
}

export interface TaxCategoryBreakdown {
  category: TaxCategory;
  subtotal: number;
  allocatedDiscount: number;
  base: number;
  service: number;
  taxRateBps: number;
  tax: number;
  total: number;
}

export interface OrderTotalsResult {
  subtotal: number;
  discount: number;
  service: number;
  tax: number;
  total: number;
  taxBreakdown: TaxCategoryBreakdown[];
}

export interface PaymentEntry {
  method: PaymentMethod;
  amount: number;
  tendered?: number;
}

export interface SettlementResult {
  total: number;
  paidAmount: number;
  remainingDue: number;
  changeAmount: number;
  isSettled: boolean;
}

const CATEGORY_ORDER: TaxCategory[] = ['fnb', 'hiburan', 'hiburan_khusus'];

export function calculateOrderTotals(
  lines: OrderLineInput[],
  discount: number,
  config: TaxConfig
): OrderTotalsResult {
  assertNonNegativeInteger(discount, 'discount');
  assertNonNegativeInteger(config.serviceChargeBps, 'serviceChargeBps');

  const activeSubtotals = new Map<TaxCategory, number>();

  for (const line of lines) {
    assertNonNegativeInteger(line.unitPrice, `line(${line.id}).unitPrice`);
    if (!Number.isInteger(line.qty) || line.qty <= 0) {
      throw new RangeError(`INVALID_QTY: line(${line.id}).qty must be a positive integer`);
    }
    if (line.status === 'void') continue;
    const prev = activeSubtotals.get(line.taxCategory) ?? 0;
    activeSubtotals.set(line.taxCategory, prev + line.qty * line.unitPrice);
  }

  const orderedCategories = CATEGORY_ORDER.filter((c) => (activeSubtotals.get(c) ?? 0) > 0);
  const subtotal = orderedCategories.reduce((s, c) => s + (activeSubtotals.get(c) ?? 0), 0);

  if (discount > subtotal) {
    throw new RangeError('DISCOUNT_EXCEEDS_SUBTOTAL: discount cannot exceed subtotal');
  }

  if (subtotal === 0) {
    return {
      subtotal: 0,
      discount: 0,
      service: 0,
      tax: 0,
      total: 0,
      taxBreakdown: [],
    };
  }

  // Largest remainder proportional discount allocation across active tax categories
  const allocations = orderedCategories.map((category, index) => {
    const catSub = activeSubtotals.get(category) ?? 0;
    const exact = (catSub * discount) / subtotal;
    const floorVal = Math.floor(exact);
    return {
      category,
      index,
      catSub,
      floorVal,
      remainder: exact - floorVal,
    };
  });

  let remainingDiscount = discount - allocations.reduce((s, a) => s + a.floorVal, 0);
  const sortedByRemainder = [...allocations].sort((a, b) => {
    if (b.remainder !== a.remainder) return b.remainder - a.remainder;
    return a.index - b.index;
  });

  for (let i = 0; i < sortedByRemainder.length && remainingDiscount > 0; i++) {
    const target = sortedByRemainder[i];
    if (target) {
      target.floorVal += 1;
      remainingDiscount -= 1;
    }
  }

  const taxBreakdown: TaxCategoryBreakdown[] = allocations.map((a) => {
    const taxRateBps = config.taxRatesBps[a.category] ?? 0;
    assertNonNegativeInteger(taxRateBps, `taxRatesBps.${a.category}`);
    const base = a.catSub - a.floorVal;
    const service = applyBps(base, config.serviceChargeBps);
    const tax = applyBps(base + service, taxRateBps);
    return {
      category: a.category,
      subtotal: a.catSub,
      allocatedDiscount: a.floorVal,
      base,
      service,
      taxRateBps,
      tax,
      total: base + service + tax,
    };
  });

  const service = taxBreakdown.reduce((s, b) => s + b.service, 0);
  const tax = taxBreakdown.reduce((s, b) => s + b.tax, 0);
  const total = subtotal - discount + service + tax;

  return {
    subtotal,
    discount,
    service,
    tax,
    total,
    taxBreakdown,
  };
}

export function settlePayments(total: number, payments: PaymentEntry[]): SettlementResult {
  assertNonNegativeInteger(total, 'total');
  let paidAmount = 0;
  let changeAmount = 0;

  for (const p of payments) {
    assertNonNegativeInteger(p.amount, 'payment.amount');
    if (p.amount <= 0) {
      throw new RangeError('INVALID_PAYMENT_AMOUNT: payment amount must be > 0');
    }
    if (p.tendered !== undefined) {
      assertNonNegativeInteger(p.tendered, 'payment.tendered');
      if (p.tendered < p.amount) {
        throw new RangeError('TENDERED_LESS_THAN_AMOUNT: tendered cannot be less than amount');
      }
      if (p.method === 'cash') {
        changeAmount += p.tendered - p.amount;
      }
    }
    paidAmount += p.amount;
  }

  const remainingDue = Math.max(0, total - paidAmount);
  return {
    total,
    paidAmount,
    remainingDue,
    changeAmount,
    isSettled: paidAmount === total,
  };
}
