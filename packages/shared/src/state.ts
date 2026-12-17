import type { OrderStatus } from './enums.js';
import { assertNonNegativeInteger } from './money.js';

const ORDER_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  open: ['paid', 'void'],
  paid: ['void'],
  void: [],
};

export function canTransitionOrderStatus(from: OrderStatus, to: OrderStatus): boolean {
  return ORDER_TRANSITIONS[from].includes(to);
}

export function calculateExpectedShiftCash(input: {
  openingCash: number;
  appliedCashPayments: number;
  cashVoidRefunds: number;
}): number {
  assertNonNegativeInteger(input.openingCash, 'openingCash');
  assertNonNegativeInteger(input.appliedCashPayments, 'appliedCashPayments');
  assertNonNegativeInteger(input.cashVoidRefunds, 'cashVoidRefunds');
  return input.openingCash + input.appliedCashPayments - input.cashVoidRefunds;
}
