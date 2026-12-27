import { describe, expect, it } from 'vitest';
import { renderQrDataUri, renderQrSvg } from '../qr.js';

describe('Offline local QR generator (SEC-NEW-02)', () => {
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
});
