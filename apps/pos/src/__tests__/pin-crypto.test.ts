import { describe, expect, it } from 'vitest';
import {
  generateReceiptTokenBrowser,
  hashPinVerifierBrowser,
  sha256HexBrowser,
  verifyPinVerifierBrowser,
} from '../lib/crypto.js';

describe('POS PIN Verifier PBKDF2 Hardening (F-04) & Receipt Token Entropy (F-29)', () => {
  it('derives salted PBKDF2-HMAC-SHA256 verifiers and verifies matching/non-matching PINs', async () => {
    const verifier = await hashPinVerifierBrowser('salt-pos-01', '3344', 20_000);
    expect(verifier).toMatch(/^pbkdf2\$20000\$[0-9a-f]{64}$/);

    expect(await verifyPinVerifierBrowser('salt-pos-01', '3344', verifier)).toBe(true);
    expect(await verifyPinVerifierBrowser('salt-pos-01', '9999', verifier)).toBe(false);
    expect(await verifyPinVerifierBrowser('other-salt', '3344', verifier)).toBe(false);
  });

  it('remains backwards-compatible with legacy 64-hex SHA-256 verifiers until next online refresh', async () => {
    const legacy = await sha256HexBrowser('legacy-salt:4455');
    expect(await verifyPinVerifierBrowser('legacy-salt', '4455', legacy)).toBe(true);
    expect(await verifyPinVerifierBrowser('legacy-salt', '0000', legacy)).toBe(false);
  });

  it('generates >= 24-char URL-safe random receipt tokens (>= 128-bit entropy)', () => {
    const t1 = generateReceiptTokenBrowser();
    const t2 = generateReceiptTokenBrowser();
    expect(t1).toMatch(/^[A-Za-z0-9_-]{24}$/);
    expect(t2).toMatch(/^[A-Za-z0-9_-]{24}$/);
    expect(t1).not.toBe(t2);
  });
});
