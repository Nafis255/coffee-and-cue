import { describe, expect, it } from 'vitest';
import { DEFAULT_OUTLET_SETTINGS } from '../db.js';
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
});
