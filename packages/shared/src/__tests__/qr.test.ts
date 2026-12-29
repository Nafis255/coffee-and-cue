import { describe, expect, it } from 'vitest';
import {
  buildDynamicEmvQris,
  computeEmvCrc16,
  createDemoStaticEmvQris,
  parseAndValidateEmvQris,
  renderQrDataUri,
  renderQrSvg,
} from '../qr.js';

describe('Offline local QR & EMVCo QRIS generator (SEC-NEW-02 & V3-HIGH-08)', () => {
  it('renders a standalone SVG QR code without external network calls', () => {
    const svg = renderQrSvg('https://coffeecue.id/r/ABCD1234EFGH');
    expect(svg).toContain('<svg');
    expect(svg).toContain('viewBox=');
    expect(svg).toContain('<path');
  });

  it('renders an XSS-safe data URI for <img> tags', () => {
    const uri = renderQrDataUri('https://coffeecue.id/r/TOKEN999');
    expect(uri.startsWith('data:image/svg+xml;charset=utf-8,')).toBe(true);
    expect(decodeURIComponent(uri)).toContain('<svg');
  });

  it('computes standard EMVCo CRC-16/CCITT-FALSE check value 29B1 for 123456789', () => {
    expect(computeEmvCrc16('123456789')).toBe('29B1');
  });

  it('validates static EMVCo QRIS, rejects tampered CRC16, and generates dynamic nominal QRIS', () => {
    const staticQris = createDemoStaticEmvQris('COFFEE & CUE MAKASSAR', 'MAKASSAR');
    const parsedStatic = parseAndValidateEmvQris(staticQris);
    expect(parsedStatic.valid).toBe(true);
    if (!parsedStatic.valid) return;
    expect(parsedStatic.merchantName).toBe('COFFEE & CUE MAKASSAR');
    expect(parsedStatic.merchantCity).toBe('MAKASSAR');
    expect(parsedStatic.isDynamic).toBe(false);
    expect(parsedStatic.amount).toBeNull();

    const tampered = staticQris.replace('MAKASSAR', 'MAKASSAX');
    expect(parseAndValidateEmvQris(tampered).valid).toBe(false);

    const dynamicQris = buildDynamicEmvQris(staticQris, 157_500);
    const parsedDynamic = parseAndValidateEmvQris(dynamicQris);
    expect(parsedDynamic.valid).toBe(true);
    if (!parsedDynamic.valid) return;
    expect(parsedDynamic.isDynamic).toBe(true);
    expect(parsedDynamic.amount).toBe(157_500);
    expect(parsedDynamic.merchantName).toBe('COFFEE & CUE MAKASSAR');
    expect(dynamicQris).toContain('010212');
    expect(dynamicQris).toContain('5406157500');
  });
});
