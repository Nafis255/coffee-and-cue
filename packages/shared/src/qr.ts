import { renderSVG } from 'uqr';

/**
 * Generates a pure local SVG QR code string without any external network requests.
 * Keeps secret capability URLs (e.g. /r/:token) and POS QRIS payloads 100% offline & private.
 */
export function renderQrSvg(data: string): string {
  return renderSVG(data, {
    ecc: 'M',
    border: 2,
    whiteColor: '#FFFFFF',
    blackColor: '#120C09',
  });
}

/**
 * Generates an inline SVG data URI suitable for <img src={...} /> (XSS-safe & 100% offline).
 */
export function renderQrDataUri(data: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(renderQrSvg(data))}`;
}
