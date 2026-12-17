import { assertNonNegativeInteger } from './money.js';

export interface RecipeCostLine {
  qty: number;
  avgCostPer1000: number;
}

/**
 * Weighted average HPP per 1,000 base units on new purchase.
 * Negative existing stock (from offline sales) is treated as 0 (PRD 8.3).
 */
export function calculateWeightedAvgCost(
  currentStock: number,
  currentAvgCostPer1000: number,
  purchaseQty: number,
  purchaseCostPer1000: number
): number {
  assertNonNegativeInteger(currentAvgCostPer1000, 'currentAvgCostPer1000');
  assertNonNegativeInteger(purchaseCostPer1000, 'purchaseCostPer1000');
  if (purchaseQty <= 0) {
    throw new RangeError('INVALID_PURCHASE_QTY: purchaseQty must be > 0');
  }
  const effectiveStock = Math.max(0, currentStock);
  const numerator = effectiveStock * currentAvgCostPer1000 + purchaseQty * purchaseCostPer1000;
  const denominator = effectiveStock + purchaseQty;
  return Math.round(numerator / denominator);
}

export function calculateRecipeHpp(lines: RecipeCostLine[]): number {
  const exact = lines.reduce((sum, l) => sum + (l.qty * l.avgCostPer1000) / 1000, 0);
  return Math.round(exact);
}

export function calculateMarginPercent(price: number, hpp: number): number {
  if (price <= 0) return 0;
  return ((price - hpp) / price) * 100;
}
