import { settings } from '@coffee-and-cue/db';
import type { TaxConfig } from '@coffee-and-cue/shared';
import type { PgDatabase } from 'drizzle-orm/pg-core';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyDb = PgDatabase<any, any, any>;

/**
 * Canonical allowlist of public/outlet configuration keys readable by Admin/POS
 * and writable via PUT /api/v1/settings. Keeps internal/secret keys strictly excluded.
 */
export const ALLOWED_SETTING_KEYS = new Set<string>([
  'outlet_name',
  'outlet_address',
  'outlet_phone',
  'store_name',
  'store_address',
  'service_bps',
  'service_charge_bps',
  'tax_bps_fnb',
  'tax_bps_hiburan',
  'tax_bps_hiburan_khusus',
  'tax_rates_bps',
  'cashier_max_discount_bps',
  'cash_variance_note_threshold',
  'open_time',
  'close_time',
  'business_hours',
  'day_start_hour',
  'utc_offset_minutes',
  'session_minimum_minutes',
  'session_round_up_minutes',
  'session_min_minutes',
  'session_rounding_minutes',
  'minimum_minutes',
  'rounding_minutes',
  'holidays',
  'receipt_width_mm',
  'pos_idle_lock_minutes',
  'qris_image_url',
  'qris_emv_payload',
]);

export const DEFAULT_TAX_CONFIG: TaxConfig = {
  serviceChargeBps: 500,
  taxRatesBps: {
    fnb: 1000,
    hiburan: 1000,
    hiburan_khusus: 1500,
  },
};

function readNumber(val: unknown): number | undefined {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string' && val.trim() !== '') {
    const n = Number(val);
    if (Number.isFinite(n)) return n;
  }
  return undefined;
}

function readString(val: unknown): string | undefined {
  return typeof val === 'string' && val.trim().length > 0 ? val.trim() : undefined;
}

async function loadSettingsMap(db: AnyDb): Promise<Map<string, unknown>> {
  const rows = await db.select().from(settings);
  return new Map(rows.map((r) => [r.key, r.value]));
}

export async function loadTaxConfig(db: AnyDb): Promise<TaxConfig> {
  const map = await loadSettingsMap(db);
  const serviceChargeBps =
    readNumber(map.get('service_bps')) ??
    readNumber(map.get('service_charge_bps')) ??
    DEFAULT_TAX_CONFIG.serviceChargeBps;

  const rawRates = map.get('tax_rates_bps') as Record<string, unknown> | undefined;
  const fnb =
    readNumber(map.get('tax_bps_fnb')) ??
    readNumber(rawRates?.fnb) ??
    DEFAULT_TAX_CONFIG.taxRatesBps.fnb;
  const hiburan =
    readNumber(map.get('tax_bps_hiburan')) ??
    readNumber(rawRates?.hiburan) ??
    DEFAULT_TAX_CONFIG.taxRatesBps.hiburan;
  const hiburanKhusus =
    readNumber(map.get('tax_bps_hiburan_khusus')) ??
    readNumber(rawRates?.hiburan_khusus) ??
    DEFAULT_TAX_CONFIG.taxRatesBps.hiburan_khusus;

  return {
    serviceChargeBps: Math.max(0, Math.round(serviceChargeBps)),
    taxRatesBps: {
      fnb: Math.max(0, Math.round(fnb)),
      hiburan: Math.max(0, Math.round(hiburan)),
      hiburan_khusus: Math.max(0, Math.round(hiburanKhusus)),
    },
  };
}

export async function loadRateConfig(db: AnyDb): Promise<{
  openTime: string;
  closeTime: string;
  roundUpMinutes: number;
  minimumMinutes: number;
  holidays: string[];
  operationalDayStartHour: number;
  utcOffsetMinutes: number;
}> {
  const map = await loadSettingsMap(db);
  const hours = map.get('business_hours') as { open?: string; close?: string } | undefined;
  const holidays = Array.isArray(map.get('holidays'))
    ? (map.get('holidays') as unknown[]).filter((h): h is string => typeof h === 'string')
    : [];

  const openTime = readString(map.get('open_time')) ?? readString(hours?.open) ?? '10:00';
  const closeTime = readString(map.get('close_time')) ?? readString(hours?.close) ?? '02:00';
  const roundUpMinutes =
    readNumber(map.get('session_round_up_minutes')) ??
    readNumber(map.get('session_rounding_minutes')) ??
    readNumber(map.get('rounding_minutes')) ??
    15;
  const minimumMinutes =
    readNumber(map.get('session_minimum_minutes')) ??
    readNumber(map.get('session_min_minutes')) ??
    readNumber(map.get('minimum_minutes')) ??
    60;
  const rawDayStart = readNumber(map.get('day_start_hour')) ?? 6;
  const operationalDayStartHour = Math.min(23, Math.max(0, Math.round(rawDayStart)));
  const rawUtcOffset = readNumber(map.get('utc_offset_minutes')) ?? 480;
  const utcOffsetMinutes = Math.min(840, Math.max(-720, Math.round(rawUtcOffset)));

  return {
    openTime,
    closeTime,
    roundUpMinutes: Math.max(1, Math.round(roundUpMinutes)),
    minimumMinutes: Math.max(1, Math.round(minimumMinutes)),
    holidays,
    operationalDayStartHour,
    utcOffsetMinutes,
  };
}

export async function loadCashierMaxDiscountBps(db: AnyDb): Promise<number> {
  const map = await loadSettingsMap(db);
  const raw = readNumber(map.get('cashier_max_discount_bps'));
  if (raw === undefined) return 1000;
  return Math.min(10_000, Math.max(0, Math.round(raw)));
}

export async function loadBusinessHoursSpanHours(db: AnyDb): Promise<number> {
  const { openTime, closeTime } = await loadRateConfig(db);
  const parseMinutes = (hhmm: string, fallback: number) => {
    if (!/^\d{2}:\d{2}$/.test(hhmm)) return fallback;
    const [h = 0, m = 0] = hhmm.split(':').map(Number);
    return h * 60 + m;
  };
  const openMin = parseMinutes(openTime, 10 * 60);
  let closeMin = parseMinutes(closeTime, 2 * 60);
  if (closeMin <= openMin) closeMin += 24 * 60;
  return Math.max(1, (closeMin - openMin) / 60);
}
