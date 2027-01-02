import { describe, expect, it } from 'vitest';
import { formatRupiahDigits, sanitizeCurrencyDigits } from '../CurrencyInput.js';

describe('CurrencyInput sanitization & formatting (R2-CRIT-05)', () => {
  it('strips Indonesian accounting comma-decimal suffixes without 100x inflation', () => {
    expect(sanitizeCurrencyDigits('Rp 28.000,00')).toBe('28000');
    expect(sanitizeCurrencyDigits('185.000,50')).toBe('185000');
    expect(sanitizeCurrencyDigits('1.250.000,00')).toBe('1250000');
    expect(formatRupiahDigits('Rp 28.000,00')).toBe('28.000');
  });

  it('strips 1-2 digit dot decimals while preserving 3-digit thousand separators', () => {
    expect(sanitizeCurrencyDigits('28000.00')).toBe('28000');
    expect(sanitizeCurrencyDigits('45000.5')).toBe('45000');
    expect(sanitizeCurrencyDigits('28.000')).toBe('28000');
    expect(sanitizeCurrencyDigits('1.000.000')).toBe('1000000');
  });

  it('strips leading zeros and enforces safe upper digit cap against extreme pastes', () => {
    expect(sanitizeCurrencyDigits('0035000')).toBe('35000');
    expect(sanitizeCurrencyDigits('0')).toBe('0');
    expect(sanitizeCurrencyDigits('')).toBe('');
    const huge = '9'.repeat(350);
    const cleaned = sanitizeCurrencyDigits(huge);
    expect(cleaned).toBe('9'.repeat(12));
    expect(Number.isSafeInteger(Number.parseInt(cleaned, 10))).toBe(true);
    expect(formatRupiahDigits(huge)).toBe('999.999.999.999');
  });
});
