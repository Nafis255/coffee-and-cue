export function assertIntegerRupiah(value: number, label = 'amount'): number {
  if (!Number.isFinite(value) || !Number.isInteger(value)) {
    throw new RangeError(`FRACTIONAL_OR_INVALID_MONEY: ${label} must be an integer Rupiah`);
  }
  return value;
}

export function assertNonNegativeInteger(value: number, label = 'amount'): number {
  assertIntegerRupiah(value, label);
  if (value < 0) {
    throw new RangeError(`NEGATIVE_VALUE: ${label} cannot be negative`);
  }
  return value;
}

/**
 * Apply percentage stored in basis points (1000 bps = 10%, 500 bps = 5%)
 * and round to nearest integer Rupiah.
 */
export function applyBps(amount: number, bps: number): number {
  assertIntegerRupiah(amount, 'amount');
  assertNonNegativeInteger(bps, 'bps');
  if (bps === 0 || amount === 0) return 0;
  return Math.round((amount * bps) / 10_000);
}

export function formatRp(amount: number): string {
  const rounded = Math.round(amount);
  const abs = Math.abs(rounded);
  const formatted = abs.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${rounded < 0 ? '-Rp ' : 'Rp '}${formatted}`;
}
