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

export interface EmvTlvEntry {
  tag: string;
  value: string;
}

export type EmvQrisValidationResult =
  | {
      valid: true;
      normalized: string;
      merchantName: string;
      merchantCity: string;
      countryCode: string;
      isDynamic: boolean;
      amount: number | null;
      entries: EmvTlvEntry[];
    }
  | {
      valid: false;
      error: string;
    };

function formatEmvTlv(tag: string, value: string): string {
  const len = String(value.length).padStart(2, '0');
  return `${tag}${len}${value}`;
}

/**
 * Computes EMVCo Book 4 CRC-16/CCITT-FALSE (poly 0x1021, init 0xFFFF, xorOut 0x0000)
 * as a 4-character uppercase hexadecimal string.
 */
export function computeEmvCrc16(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let crc = 0xffff;
  for (let i = 0; i < bytes.length; i++) {
    crc ^= (bytes[i]! << 8) & 0xffff;
    for (let bit = 0; bit < 8; bit++) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

/**
 * Builds a valid CRC-verified sample Indonesian Static EMVCo QRIS string for demo/testing.
 */
export function createDemoStaticEmvQris(
  merchantName = 'COFFEE & CUE MAKASSAR',
  merchantCity = 'MAKASSAR'
): string {
  const cleanName = merchantName.trim().slice(0, 25) || 'COFFEE & CUE';
  const cleanCity = merchantCity.trim().slice(0, 15) || 'MAKASSAR';
  const mai26 =
    formatEmvTlv('00', 'ID.CO.QRIS.WWW') +
    formatEmvTlv('01', '936009143000088991') +
    formatEmvTlv('02', '000088991') +
    formatEmvTlv('03', 'UMI');
  const mai51 =
    formatEmvTlv('00', 'ID.CO.QRIS.WWW') +
    formatEmvTlv('02', 'ID1026000889901') +
    formatEmvTlv('03', 'UMI');

  const body =
    formatEmvTlv('00', '01') +
    formatEmvTlv('01', '11') +
    formatEmvTlv('26', mai26) +
    formatEmvTlv('51', mai51) +
    formatEmvTlv('52', '5812') +
    formatEmvTlv('53', '360') +
    formatEmvTlv('58', 'ID') +
    formatEmvTlv('59', cleanName) +
    formatEmvTlv('60', cleanCity) +
    formatEmvTlv('61', '90111') +
    '6304';

  return `${body}${computeEmvCrc16(body)}`;
}

/**
 * Parses and validates an EMVCo Merchant-Presented QRIS string, including TLV structure
 * and Tag 63 CRC-16/CCITT-FALSE integrity check.
 */
export function parseAndValidateEmvQris(rawPayload: string): EmvQrisValidationResult {
  const str = rawPayload.trim();
  if (str.length < 32 || str.length > 1024) {
    return {
      valid: false,
      error: 'Panjang string EMVCo QRIS harus antara 32 hingga 1024 karakter.',
    };
  }
  if (!str.startsWith('000201')) {
    return {
      valid: false,
      error: 'String EMVCo QRIS harus diawali indikator format "000201".',
    };
  }

  const entries: EmvTlvEntry[] = [];
  let idx = 0;
  while (idx < str.length) {
    if (idx + 4 > str.length) {
      return { valid: false, error: 'Struktur tag TLV EMVCo QRIS terpotong atau tidak lengkap.' };
    }
    const tag = str.slice(idx, idx + 2);
    const lenStr = str.slice(idx + 2, idx + 4);
    if (!/^\d{2}$/.test(tag) || !/^\d{2}$/.test(lenStr)) {
      return { valid: false, error: `Format tag/panjang TLV tidak valid pada posisi ${idx}.` };
    }
    const len = Number(lenStr);
    if (len <= 0 || idx + 4 + len > str.length) {
      return { valid: false, error: `Panjang nilai tag ${tag} melebihi batas string QRIS.` };
    }
    const value = str.slice(idx + 4, idx + 4 + len);
    entries.push({ tag, value });
    idx += 4 + len;
  }

  const lastEntry = entries[entries.length - 1];
  if (!lastEntry || lastEntry.tag !== '63' || lastEntry.value.length !== 4) {
    return {
      valid: false,
      error: 'String EMVCo QRIS harus diakhiri checksum Tag 63 sepanjang 4 karakter hex.',
    };
  }

  const expectedCrc = computeEmvCrc16(str.slice(0, str.length - 4));
  if (lastEntry.value.toUpperCase() !== expectedCrc) {
    return {
      valid: false,
      error: `Checksum CRC-16 QRIS tidak cocok (tertulis ${lastEntry.value}, seharusnya ${expectedCrc}). Periksa kembali salinan string QRIS.`,
    };
  }

  const tagMap = new Map(entries.map((e) => [e.tag, e.value]));
  const hasMerchantAccount = entries.some((e) => {
    const n = Number(e.tag);
    return n >= 26 && n <= 51;
  });
  if (!hasMerchantAccount) {
    return {
      valid: false,
      error: 'Informasi akun merchant QRIS (Tag 26-51) tidak ditemukan.',
    };
  }

  const merchantName = tagMap.get('59')?.trim() ?? '';
  const merchantCity = tagMap.get('60')?.trim() ?? '';
  const countryCode = tagMap.get('58')?.trim() ?? '';
  if (!merchantName || !countryCode) {
    return {
      valid: false,
      error: 'Nama merchant (Tag 59) atau kode negara (Tag 58) tidak ditemukan di string QRIS.',
    };
  }

  const rawAmount = tagMap.get('54');
  const parsedAmount =
    rawAmount !== undefined && /^\d+(?:\.\d+)?$/.test(rawAmount) ? Number(rawAmount) : null;
  const canonicalStr = `${str.slice(0, str.length - 4)}${expectedCrc}`;

  return {
    valid: true,
    normalized: canonicalStr,
    merchantName,
    merchantCity,
    countryCode,
    isDynamic: tagMap.get('01') === '12',
    amount: parsedAmount,
    entries,
  };
}

/**
 * Converts a validated Indonesian static/dynamic EMVCo QRIS payload into a dynamic nominal
 * EMVCo QRIS payload (Tag 01 = "12", Tag 53 = "360", Tag 54 = integer Rupiah, recalculated Tag 63 CRC-16).
 */
export function buildDynamicEmvQris(basePayload: string, amountIdr: number): string {
  const parsed = parseAndValidateEmvQris(basePayload);
  if (!parsed.valid) {
    throw new Error(parsed.error);
  }
  const rounded = Math.round(amountIdr);
  if (!Number.isFinite(rounded) || rounded <= 0 || rounded > 999_999_999) {
    throw new Error('Nominal transaksi QRIS dinamis harus berupa bilangan positif Rupiah.');
  }
  const amountStr = String(rounded);
  if (amountStr.length > 13) {
    throw new Error('Nominal transaksi QRIS melebihi batas panjang EMVCo Tag 54.');
  }

  const outEntries: EmvTlvEntry[] = [];
  let sawPointOfInitiation = false;
  let sawCurrency = false;
  let insertedAmount = false;

  for (const entry of parsed.entries) {
    if (entry.tag === '63' || entry.tag === '54') continue;

    if (entry.tag === '00') {
      outEntries.push(entry);
      if (!parsed.entries.some((e) => e.tag === '01')) {
        outEntries.push({ tag: '01', value: '12' });
        sawPointOfInitiation = true;
      }
      continue;
    }

    if (entry.tag === '01') {
      outEntries.push({ tag: '01', value: '12' });
      sawPointOfInitiation = true;
      continue;
    }

    if (entry.tag === '53') {
      outEntries.push({ tag: '53', value: entry.value || '360' });
      outEntries.push({ tag: '54', value: amountStr });
      sawCurrency = true;
      insertedAmount = true;
      continue;
    }

    if (!insertedAmount && Number(entry.tag) > 54) {
      if (!sawCurrency) {
        outEntries.push({ tag: '53', value: '360' });
        sawCurrency = true;
      }
      outEntries.push({ tag: '54', value: amountStr });
      insertedAmount = true;
    }

    outEntries.push(entry);
  }

  if (!sawPointOfInitiation) {
    outEntries.splice(1, 0, { tag: '01', value: '12' });
  }
  if (!insertedAmount) {
    if (!sawCurrency) {
      outEntries.push({ tag: '53', value: '360' });
    }
    outEntries.push({ tag: '54', value: amountStr });
  }

  const bodyWithCrcPrefix = `${outEntries.map((e) => formatEmvTlv(e.tag, e.value)).join('')}6304`;
  return `${bodyWithCrcPrefix}${computeEmvCrc16(bodyWithCrcPrefix)}`;
}
