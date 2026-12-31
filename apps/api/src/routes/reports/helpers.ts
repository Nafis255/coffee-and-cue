import type { Context } from 'hono';
import { z } from 'zod';
import type { users } from '@coffee-and-cue/db';
import {
  can,
  type PermissionAction,
  type TaxCategoryBreakdown,
} from '@coffee-and-cue/shared';
import { ApiError } from '../../errors.js';
import type { AppDb } from '../../sync-engine.js';
import { loadBusinessHoursSpanHours, loadRateConfig } from '../../settings-helpers.js';
import type { RealtimeEventBus } from '../../realtime.js';

export interface ReportsDeps {
  db: AppDb;
  realtimeBus: RealtimeEventBus;
  requireAdminAuth: (c: Context) => Promise<typeof users.$inferSelect>;
  getNow: () => Date;
}

export interface ReportsRouteContext {
  db: AppDb;
  realtimeBus: RealtimeEventBus;
  getNow: () => Date;
  requirePerm: (c: Context, action: PermissionAction) => Promise<typeof users.$inferSelect>;
}

export function createReportsRouteContext(deps: ReportsDeps): ReportsRouteContext {
  const { db, realtimeBus, requireAdminAuth, getNow } = deps;
  return {
    db,
    realtimeBus,
    getNow,
    requirePerm: async (c: Context, action: PermissionAction) => {
      const user = await requireAdminAuth(c);
      if (!can(user.role, action)) {
        throw new ApiError('FORBIDDEN', 403, 'Anda tidak memiliki izin untuk mengakses laporan ini');
      }
      return user;
    },
  };
}

export const WITA_OFFSET_MS = 8 * 60 * 60 * 1000;
export const OP_DAY_START_HOUR = 6; // 06:00 WITA
export const OP_DAY_SHIFT_MS = (8 - OP_DAY_START_HOUR) * 60 * 60 * 1000; // +2h from UTC
export const DAY_MS = 24 * 60 * 60 * 1000;

export interface OperationalDayOptions {
  dayStartHour?: number;
  utcOffsetMinutes?: number;
}

function getOpDayShiftMs(opts?: OperationalDayOptions): number {
  const utcOffsetMin = opts?.utcOffsetMinutes ?? 480;
  const dayStartHr = opts?.dayStartHour ?? OP_DAY_START_HOUR;
  return (utcOffsetMin - dayStartHr * 60) * 60 * 1000;
}

export async function loadOperationalDayOptions(
  db: AppDb
): Promise<{ dayStartHour: number; utcOffsetMinutes: number }> {
  const cfg = await loadRateConfig(db);
  return {
    dayStartHour: cfg.operationalDayStartHour,
    utcOffsetMinutes: cfg.utcOffsetMinutes,
  };
}
export const MAX_REPORT_SPAN_DAYS = 366;
export const IN_ARRAY_CHUNK_SIZE = 2000;
const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function parseKeysetCursor(raw: string): { date: Date; id: string | null } {
  const sepIdx = raw.indexOf('|');
  const isoPart = sepIdx >= 0 ? raw.slice(0, sepIdx) : raw;
  const idPart = sepIdx >= 0 ? raw.slice(sepIdx + 1) : null;
  const date = new Date(isoPart);
  if (Number.isNaN(date.getTime()) || (idPart !== null && !UUID_RE.test(idPart))) {
    throw new ApiError('VALIDATION_FAILED', 400, 'Cursor tidak valid');
  }
  return { date, id: idPart };
}

export function escapeLikePattern(raw: string): string {
  return raw.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

export async function fetchInChunks<T>(
  ids: string[],
  fetcher: (chunk: string[]) => Promise<T[]>,
  chunkSize = IN_ARRAY_CHUNK_SIZE
): Promise<T[]> {
  if (ids.length === 0) return [];
  if (ids.length <= chunkSize) return fetcher(ids);
  const out: T[] = [];
  for (let i = 0; i < ids.length; i += chunkSize) {
    const part = await fetcher(ids.slice(i, i + chunkSize));
    out.push(...part);
  }
  return out;
}

export const MONTH_LABELS_ID = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'Mei',
  'Jun',
  'Jul',
  'Agu',
  'Sep',
  'Okt',
  'Nov',
  'Des',
];

export const voidOrderBodySchema = z.object({
  reason: z.string().trim().min(1),
});

export function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/** Converts a Date to its operational day key (YYYY-MM-DD, honoring day_start_hour & utc_offset_minutes). */
export function getOperationalDayKey(date: Date, opts?: OperationalDayOptions): string {
  const shifted = new Date(date.getTime() + getOpDayShiftMs(opts));
  return `${shifted.getUTCFullYear()}-${pad2(shifted.getUTCMonth() + 1)}-${pad2(shifted.getUTCDate())}`;
}

/** Returns inclusive UTC Date for start of operational day YYYY-MM-DD. */
export function operationalDayStart(dateKey: string, opts?: OperationalDayOptions): Date {
  const [y = 1970, m = 1, d = 1] = dateKey.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, 0, 0, 0) - getOpDayShiftMs(opts));
}

/** Adds whole days to a YYYY-MM-DD key. */
export function addDaysToKey(dateKey: string, deltaDays: number): string {
  const [y = 1970, m = 1, d = 1] = dateKey.split('-').map(Number);
  const next = new Date(Date.UTC(y, m - 1, d + deltaDays, 0, 0, 0));
  return `${next.getUTCFullYear()}-${pad2(next.getUTCMonth() + 1)}-${pad2(next.getUTCDate())}`;
}

export function diffDaysInclusive(fromKey: string, toKey: string): number {
  const start = operationalDayStart(fromKey).getTime();
  const end = operationalDayStart(toKey).getTime();
  return Math.round((end - start) / DAY_MS) + 1;
}

export function parseDateRange(
  fromParam: string | undefined,
  toParam: string | undefined,
  now: Date,
  defaultSpanDays: number,
  opts?: OperationalDayOptions
): { from: string; to: string; startDate: Date; endDate: Date; spanDays: number } {
  const todayKey = getOperationalDayKey(now, opts);
  const to = toParam && toParam.trim() ? toParam.trim() : todayKey;
  const from =
    fromParam && fromParam.trim()
      ? fromParam.trim()
      : addDaysToKey(to, -(defaultSpanDays - 1));

  if (!DATE_KEY_RE.test(from) || !DATE_KEY_RE.test(to)) {
    throw new ApiError('VALIDATION_FAILED', 400, 'Format tanggal harus YYYY-MM-DD');
  }
  if (from > to) {
    throw new ApiError('VALIDATION_FAILED', 400, 'Tanggal mulai tidak boleh setelah tanggal akhir');
  }

  const startDate = operationalDayStart(from, opts);
  const endDate = operationalDayStart(addDaysToKey(to, 1), opts);
  const spanDays = diffDaysInclusive(from, to);
  if (spanDays > MAX_REPORT_SPAN_DAYS) {
    throw new ApiError(
      'VALIDATION_FAILED',
      400,
      `Rentang tanggal laporan maksimal ${MAX_REPORT_SPAN_DAYS} hari`
    );
  }
  return { from, to, startDate, endDate, spanDays };
}

export function getWitaParts(
  date: Date,
  utcOffsetMinutes = 480
): { hour: number; dayOfWeek: number } {
  const local = new Date(date.getTime() + utcOffsetMinutes * 60 * 1000);
  return {
    hour: local.getUTCHours(),
    dayOfWeek: local.getUTCDay(), // 0 = Sun ... 6 = Sat
  };
}

export function getIsoWeekKey(dateKey: string): string {
  const [y = 1970, m = 1, d = 1] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const dayNum = dt.getUTCDay() || 7;
  dt.setUTCDate(dt.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(dt.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((dt.getTime() - yearStart.getTime()) / DAY_MS + 1) / 7);
  return `${dt.getUTCFullYear()}-W${pad2(weekNo)}`;
}

export function pctDelta(current: number, previous: number): number | null {
  if (previous === 0) {
    return current === 0 ? 0 : null;
  }
  return Math.round(((current - previous) / previous) * 1000) / 10;
}

export function csvEscape(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') {
    return Number.isFinite(value) ? String(value) : '';
  }
  if (typeof value === 'boolean') {
    return String(value);
  }
  let raw = String(value);
  if (/^[=+\-@\t\r]/.test(raw) || /^\s+[=+\-@]/.test(raw)) {
    raw = `'${raw}`;
  }
  if (/[",\r\n]/.test(raw)) {
    return `"${raw.replace(/"/g, '""')}"`;
  }
  return raw;
}

export function buildCsv(headers: string[], rows: Array<Array<unknown>>): string {
  const lines = [headers.map(csvEscape).join(',')];
  for (const row of rows) {
    lines.push(row.map(csvEscape).join(','));
  }
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

export function parseTaxBreakdown(raw: unknown): TaxCategoryBreakdown[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (item): item is TaxCategoryBreakdown =>
      typeof item === 'object' &&
      item !== null &&
      typeof (item as Record<string, unknown>).category === 'string' &&
      typeof (item as Record<string, unknown>).tax === 'number'
  );
}

export async function getOperatingHoursPerDay(db: AppDb): Promise<number> {
  return loadBusinessHoursSpanHours(db);
}
