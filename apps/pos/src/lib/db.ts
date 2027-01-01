import Dexie, { type EntityTable } from 'dexie';
import {
  createDemoStaticEmvQris,
  type DayType,
  type OrderType,
  type PaymentMethod,
  type TableType,
  type TaxCategory,
  type TaxCategoryBreakdown,
  type UserRole,
} from '@coffee-and-cue/shared';

const IS_DEMO_MODE =
  import.meta.env.VITE_DEMO_MODE === 'true' ||
  (import.meta.env.DEV && import.meta.env.VITE_DEMO_MODE !== 'false');

export type PosPrinterMode = 'screen' | 'network' | 'qz';

export interface LocalPrinterConfig {
  mode: PosPrinterMode;
  paperWidthOverride: 'outlet_default' | '80mm' | '58mm';
  networkEndpoint: string;
  qzPrinterName: string;
  openCashDrawer: boolean;
  autoPrintChecker: boolean;
}

export const DEFAULT_PRINTER_CONFIG: LocalPrinterConfig = {
  mode: 'screen',
  paperWidthOverride: 'outlet_default',
  networkEndpoint: 'http://127.0.0.1:9100/print',
  qzPrinterName: 'POS-Thermal',
  openCashDrawer: true,
  autoPrintChecker: false,
};

export interface LocalMeta {
  key: string;
  value: unknown;
}

export interface LocalOutletSettings {
  outletName: string;
  outletAddress: string;
  serviceBps: number;
  taxBpsFnb: number;
  taxBpsHiburan: number;
  taxBpsHiburanKhusus: number;
  sessionRoundUpMinutes: number;
  sessionMinimumMinutes: number;
  cashVarianceNoteThreshold: number;
  cashierMaxDiscountBps: number;
  holidays: string[];
  openTime: string;
  closeTime: string;
  dayStartHour: number;
  utcOffsetMinutes: number;
  receiptWidthMm: 58 | 80;
  posIdleLockMinutes: number;
  qrisImageUrl: string | null;
  qrisEmvPayload: string | null;
}

export const DEFAULT_OUTLET_SETTINGS: LocalOutletSettings = {
  outletName: 'Coffee & Cue Makassar',
  outletAddress: 'Jl. Penghibur No. 48, Losari, Makassar',
  serviceBps: 500,
  taxBpsFnb: 1000,
  taxBpsHiburan: 1000,
  taxBpsHiburanKhusus: 1500,
  sessionRoundUpMinutes: 15,
  sessionMinimumMinutes: 60,
  cashVarianceNoteThreshold: 10_000,
  cashierMaxDiscountBps: 1000,
  holidays: ['2026-08-17', '2026-12-25'],
  openTime: '10:00',
  closeTime: '02:00',
  dayStartHour: 6,
  utcOffsetMinutes: 480,
  receiptWidthMm: 80,
  posIdleLockMinutes: 5,
  qrisImageUrl: null,
  qrisEmvPayload: IS_DEMO_MODE
    ? createDemoStaticEmvQris('COFFEE & CUE MAKASSAR', 'MAKASSAR')
    : null,
};

export interface LocalUser {
  id: string;
  name: string;
  role: UserRole;
  pin: string;
  pinProofKey: string;
  pinProofSalt?: string | null;
  pinVerifier?: string;
  version?: number;
  active: boolean;
}

export interface LocalMenuItem {
  id: string;
  category: string;
  name: string;
  price: number;
  taxCategory: TaxCategory;
  active: boolean;
  image?: string;
  stockStatus?: 'ok' | 'low' | 'out';
}

export interface LocalPlayTable {
  id: string;
  code: string;
  type: TableType;
  taxCategory: TaxCategory;
  active: boolean;
}

export interface LocalRatePlan {
  id: string;
  name: string;
  tableType: TableType;
  dayType: DayType;
  startTime: string;
  endTime: string;
  pricePerHour: number;
}

export interface LocalTableSession {
  id: string;
  tableId: string;
  tableCode: string;
  taxCategory: TaxCategory;
  startedAt: string;
  endedAt: string | null;
  plannedMinutes?: number | null;
  billedMinutes?: number;
  amount: number;
  rateBreakdown: Array<{
    label: string;
    minutes: number;
    amount: number;
    note?: string;
    fromSessionId?: string;
  }>;
}

export interface LocalCashMovement {
  id: string;
  shiftId: string;
  type: 'in' | 'out';
  amount: number;
  reason: string;
  actorUserId: string;
  actorName: string;
  createdAt: string;
}

export interface LocalShift {
  id: string;
  userId: string;
  userName: string;
  openedAt: string;
  closedAt: string | null;
  openingCash: number;
  closingCash: number | null;
  leftInDrawer?: number | null;
  cashDrop?: number | null;
  cashMovements?: LocalCashMovement[];
  closeNote: string | null;
}

export interface LocalOrderItem {
  id: string;
  menuItemId: string;
  name: string;
  qty: number;
  unitPrice: number;
  taxCategory: TaxCategory;
  status: 'active' | 'void';
  voidReason?: string;
}

export interface LocalPayment {
  id: string;
  shiftId?: string;
  method: PaymentMethod;
  amount: number;
  tendered?: number;
  reference?: string;
  createdAt: string;
}

export interface LocalOrder {
  id: string;
  shiftId: string;
  type: OrderType;
  dineInTable: string | null;
  status: 'open' | 'paid' | 'void';
  items: LocalOrderItem[];
  sessions?: LocalTableSession[];
  subtotal: number;
  discount: number;
  discountReason: string | null;
  service: number;
  tax: number;
  total: number;
  taxBreakdown: TaxCategoryBreakdown[];
  payments: LocalPayment[];
  receiptToken: string;
  createdAt: string;
  paidAt: string | null;
  voidReason: string | null;
  voidedShiftId?: string | null;
}

export type OutboxStatus = 'pending' | 'applied' | 'duplicate' | 'rejected';

export interface OutboxMutation {
  mutationId: string;
  seq: number;
  type: string;
  actorUserId: string;
  actorName: string;
  actorProof: string;
  approverUserId?: string;
  approverProof?: string;
  occurredAt: string;
  skewAtCreationMs: number;
  retryOf?: string;
  payload: Record<string, unknown>;
  status: OutboxStatus;
  errorCode?: string;
  errorMessage?: string;
  createdAt: string;
}

class PosDatabase extends Dexie {
  meta!: EntityTable<LocalMeta, 'key'>;
  users!: EntityTable<LocalUser, 'id'>;
  menuItems!: EntityTable<LocalMenuItem, 'id'>;
  playTables!: EntityTable<LocalPlayTable, 'id'>;
  ratePlans!: EntityTable<LocalRatePlan, 'id'>;
  shifts!: EntityTable<LocalShift, 'id'>;
  orders!: EntityTable<LocalOrder, 'id'>;
  outbox!: EntityTable<OutboxMutation, 'mutationId'>;

  constructor() {
    super('CoffeeAndCuePOS');
    this.version(2).stores({
      meta: 'key',
      users: 'id, role, active',
      menuItems: 'id, category, active',
      playTables: 'id, code, active',
      ratePlans: 'id, tableType, dayType',
      shifts: 'id, userId, openedAt, closedAt',
      orders: 'id, shiftId, status, createdAt',
      outbox: 'mutationId, seq, status, type, createdAt',
    });
  }
}

export const posDb = new PosDatabase();

// Deterministic UUIDs aligned 1:1 with packages/db/src/seed.ts so offline POS syncs out-of-the-box
const DEFAULT_USERS: LocalUser[] = [
  {
    id: '00000001-0000-4000-8000-000000000003',
    name: 'Sari Dewi',
    role: 'cashier',
    pin: '3344',
    pinProofKey: 'demo-kasir-proof-key',
    pinProofSalt: 'cc-salt-cashier1',
    active: true,
  },
  {
    id: '00000001-0000-4000-8000-000000000004',
    name: 'Fikri Nugroho',
    role: 'cashier',
    pin: '4455',
    pinProofKey: 'demo-kasir2-proof-key',
    pinProofSalt: 'cc-salt-cashier2',
    active: true,
  },
  {
    id: '00000001-0000-4000-8000-000000000002',
    name: 'Rina Kusuma',
    role: 'manager',
    pin: '2233',
    pinProofKey: 'demo-manajer-proof-key',
    pinProofSalt: 'cc-salt-manager',
    active: true,
  },
  {
    id: '00000001-0000-4000-8000-000000000001',
    name: 'Andi Pratama',
    role: 'owner',
    pin: '1122',
    pinProofKey: 'demo-owner-proof-key',
    pinProofSalt: 'cc-salt-owner',
    active: true,
  },
];

const DEFAULT_MENUS: LocalMenuItem[] = [
  { id: '00000004-0000-4000-8000-000000000001', category: 'Kopi Signature', name: 'Velvet Palm Espresso Latte', price: 28000, taxCategory: 'fnb', active: true, image: '/images/v2/hero-iced-palm-latte.webp' },
  { id: '00000004-0000-4000-8000-000000000002', category: 'Kopi Signature', name: 'Artisan Rosetta Caffe Latte', price: 30000, taxCategory: 'fnb', active: true, image: '/images/v2/hero-hot-rosetta-latte.webp' },
  { id: '00000004-0000-4000-8000-000000000003', category: 'Kopi Signature', name: 'Cold Brew Citrus Tonic', price: 32000, taxCategory: 'fnb', active: true, image: '/images/drink-coldbrew-tonic.webp' },
  { id: '00000004-0000-4000-8000-000000000004', category: 'Kopi Signature', name: 'Double Espresso Toraja', price: 22000, taxCategory: 'fnb', active: true, image: '/images/espresso-extraction.webp' },
  { id: '00000004-0000-4000-8000-000000000005', category: 'Non-Kopi', name: 'Ceremonial Uji Matcha Oat', price: 37000, taxCategory: 'fnb', active: true, image: '/images/v2/hero-matcha-cloud.webp' },
  { id: '00000004-0000-4000-8000-000000000006', category: 'Non-Kopi', name: 'Dark Signature Chocolate', price: 34000, taxCategory: 'fnb', active: true, image: '/images/drink-velvet-latte.webp' },
  { id: '00000004-0000-4000-8000-000000000007', category: 'Non-Kopi', name: 'Iced Earl Grey Citrus', price: 26000, taxCategory: 'fnb', active: true, image: '/images/drink-coldbrew-tonic.webp' },
  { id: '00000004-0000-4000-8000-000000000008', category: 'Makanan', name: 'Chicken Katsu Curry Rice', price: 48000, taxCategory: 'fnb', active: true, image: '/images/food-truffle-platter.webp' },
  { id: '00000004-0000-4000-8000-000000000009', category: 'Makanan', name: 'Truffle Brioche Toast', price: 42000, taxCategory: 'fnb', active: true, image: '/images/food-truffle-platter.webp' },
  { id: '00000004-0000-4000-8000-00000000000a', category: 'Cemilan', name: 'Classic Espresso Tiramisu', price: 38000, taxCategory: 'fnb', active: true, image: '/images/food-tiramisu.webp' },
  { id: '00000004-0000-4000-8000-00000000000b', category: 'Cemilan', name: 'Truffle Parmesan Fries', price: 28000, taxCategory: 'fnb', active: true, image: '/images/food-truffle-platter.webp' },
  { id: '00000004-0000-4000-8000-00000000000c', category: 'Cemilan', name: 'Lounge Billiard Platter', price: 54000, taxCategory: 'fnb', active: true, image: '/images/food-truffle-platter.webp' },
];

const DEFAULT_TABLES: LocalPlayTable[] = [
  ...['B1', 'B2', 'B3', 'B4', 'B5', 'B6'].map((code, i) => ({
    id: `00000006-0000-4000-8000-00000000000${i + 1}`,
    code,
    type: 'regular' as const,
    taxCategory: 'hiburan' as const,
    active: true,
  })),
  ...['VIP-1', 'VIP-2'].map((code, i) => ({
    id: `00000006-0000-4000-8000-00000000000${7 + i}`,
    code,
    type: 'vip' as const,
    taxCategory: 'hiburan' as const,
    active: true,
  })),
];

const DEFAULT_RATE_PLANS: LocalRatePlan[] = [
  { id: '00000007-0000-4000-8000-000000000001', name: 'Reguler Siang Hari Kerja', tableType: 'regular', dayType: 'weekday', startTime: '10:00', endTime: '18:00', pricePerHour: 45000 },
  { id: '00000007-0000-4000-8000-000000000002', name: 'Reguler Malam Hari Kerja', tableType: 'regular', dayType: 'weekday', startTime: '18:00', endTime: '02:00', pricePerHour: 60000 },
  { id: '00000007-0000-4000-8000-000000000003', name: 'Reguler Siang Akhir Pekan', tableType: 'regular', dayType: 'weekend', startTime: '10:00', endTime: '18:00', pricePerHour: 55000 },
  { id: '00000007-0000-4000-8000-000000000004', name: 'Reguler Malam Akhir Pekan', tableType: 'regular', dayType: 'weekend', startTime: '18:00', endTime: '02:00', pricePerHour: 65000 },
  { id: '00000007-0000-4000-8000-000000000005', name: 'VIP Hari Kerja', tableType: 'vip', dayType: 'weekday', startTime: '10:00', endTime: '02:00', pricePerHour: 85000 },
  { id: '00000007-0000-4000-8000-000000000006', name: 'VIP Akhir Pekan', tableType: 'vip', dayType: 'weekend', startTime: '10:00', endTime: '02:00', pricePerHour: 95000 },
];

export async function getMeta<T>(key: string, fallback: T): Promise<T> {
  const row = await posDb.meta.get(key);
  return row ? (row.value as T) : fallback;
}

export async function setMeta(key: string, value: unknown): Promise<void> {
  await posDb.meta.put({ key, value });
}

export async function getPrinterConfig(): Promise<LocalPrinterConfig> {
  const saved = await getMeta<Partial<LocalPrinterConfig> | null>('printerConfig', null);
  const mode: PosPrinterMode =
    saved?.mode === 'network' || saved?.mode === 'qz' ? saved.mode : 'screen';
  const paperWidthOverride: LocalPrinterConfig['paperWidthOverride'] =
    saved?.paperWidthOverride === '80mm' || saved?.paperWidthOverride === '58mm'
      ? saved.paperWidthOverride
      : 'outlet_default';

  return {
    mode,
    paperWidthOverride,
    networkEndpoint:
      typeof saved?.networkEndpoint === 'string' && saved.networkEndpoint.trim()
        ? saved.networkEndpoint.trim()
        : DEFAULT_PRINTER_CONFIG.networkEndpoint,
    qzPrinterName:
      typeof saved?.qzPrinterName === 'string' && saved.qzPrinterName.trim()
        ? saved.qzPrinterName.trim()
        : DEFAULT_PRINTER_CONFIG.qzPrinterName,
    openCashDrawer: saved?.openCashDrawer !== false,
    autoPrintChecker: Boolean(saved?.autoPrintChecker),
  };
}

export async function savePrinterConfig(
  next: Partial<LocalPrinterConfig>
): Promise<LocalPrinterConfig> {
  const current = await getPrinterConfig();
  const merged: LocalPrinterConfig = {
    ...current,
    ...next,
    networkEndpoint: (next.networkEndpoint ?? current.networkEndpoint).trim(),
    qzPrinterName: (next.qzPrinterName ?? current.qzPrinterName).trim(),
  };
  await setMeta('printerConfig', merged);
  return merged;
}

export async function getOutletSettings(): Promise<LocalOutletSettings> {
  const saved = await getMeta<Partial<LocalOutletSettings> | null>('outletSettings', null);
  return {
    ...DEFAULT_OUTLET_SETTINGS,
    ...(saved ?? {}),
    holidays: Array.isArray(saved?.holidays) ? saved.holidays : DEFAULT_OUTLET_SETTINGS.holidays,
    receiptWidthMm: saved?.receiptWidthMm === 58 ? 58 : 80,
    posIdleLockMinutes:
      typeof saved?.posIdleLockMinutes === 'number' &&
      Number.isFinite(saved.posIdleLockMinutes) &&
      saved.posIdleLockMinutes >= 0 &&
      saved.posIdleLockMinutes <= 120
        ? Math.round(saved.posIdleLockMinutes)
        : DEFAULT_OUTLET_SETTINGS.posIdleLockMinutes,
    qrisImageUrl:
      saved && 'qrisImageUrl' in saved ? (saved.qrisImageUrl ?? null) : DEFAULT_OUTLET_SETTINGS.qrisImageUrl,
    qrisEmvPayload:
      saved && 'qrisEmvPayload' in saved
        ? (saved.qrisEmvPayload ?? null)
        : DEFAULT_OUTLET_SETTINGS.qrisEmvPayload,
  };
}

export async function saveOutletSettingsPatch(
  rows: Array<{ key: string; value: unknown }>
): Promise<LocalOutletSettings> {
  const current = await getOutletSettings();
  const next: LocalOutletSettings = { ...current };
  const asNum = (v: unknown, fb: number): number => {
    const n = Number(v);
    return Number.isFinite(n) ? n : fb;
  };
  for (const row of rows) {
    switch (row.key) {
      case 'outlet_name':
      case 'store_name':
        if (typeof row.value === 'string' && row.value.trim()) next.outletName = row.value.trim();
        break;
      case 'outlet_address':
      case 'store_address':
        if (typeof row.value === 'string' && row.value.trim()) next.outletAddress = row.value.trim();
        break;
      case 'service_bps':
        next.serviceBps = Math.max(0, asNum(row.value, next.serviceBps));
        break;
      case 'tax_bps_fnb':
        next.taxBpsFnb = Math.max(0, asNum(row.value, next.taxBpsFnb));
        break;
      case 'tax_bps_hiburan':
        next.taxBpsHiburan = Math.max(0, asNum(row.value, next.taxBpsHiburan));
        break;
      case 'tax_bps_hiburan_khusus':
        next.taxBpsHiburanKhusus = Math.max(0, asNum(row.value, next.taxBpsHiburanKhusus));
        break;
      case 'session_round_up_minutes':
        next.sessionRoundUpMinutes = Math.max(1, asNum(row.value, next.sessionRoundUpMinutes));
        break;
      case 'session_minimum_minutes':
        next.sessionMinimumMinutes = Math.max(1, asNum(row.value, next.sessionMinimumMinutes));
        break;
      case 'cash_variance_note_threshold':
        next.cashVarianceNoteThreshold = Math.max(0, asNum(row.value, next.cashVarianceNoteThreshold));
        break;
      case 'cashier_max_discount_bps':
        next.cashierMaxDiscountBps = Math.max(0, asNum(row.value, next.cashierMaxDiscountBps));
        break;
      case 'holidays':
        if (Array.isArray(row.value)) {
          next.holidays = row.value.filter((h): h is string => typeof h === 'string');
        }
        break;
      case 'open_time':
        if (typeof row.value === 'string' && row.value.trim()) next.openTime = row.value.trim();
        break;
      case 'close_time':
        if (typeof row.value === 'string' && row.value.trim()) next.closeTime = row.value.trim();
        break;
      case 'day_start_hour': {
        const hr = Math.round(asNum(row.value, next.dayStartHour));
        if (hr >= 0 && hr <= 23) next.dayStartHour = hr;
        break;
      }
      case 'utc_offset_minutes': {
        const off = Math.round(asNum(row.value, next.utcOffsetMinutes));
        if (off >= -720 && off <= 840) next.utcOffsetMinutes = off;
        break;
      }
      case 'receipt_width_mm':
        next.receiptWidthMm = Number(row.value) === 58 ? 58 : 80;
        break;
      case 'pos_idle_lock_minutes': {
        const mins = Math.round(asNum(row.value, next.posIdleLockMinutes));
        next.posIdleLockMinutes = Math.min(120, Math.max(0, mins));
        break;
      }
      case 'qris_image_url':
        next.qrisImageUrl =
          typeof row.value === 'string' && row.value.trim() ? row.value.trim() : null;
        break;
      case 'qris_emv_payload':
        next.qrisEmvPayload =
          typeof row.value === 'string' && row.value.trim() ? row.value.trim() : null;
        break;
      default:
        break;
    }
  }
  await setMeta('outletSettings', next);
  return next;
}

export interface IdleLockEvaluation {
  status: 'disabled' | 'active' | 'warning' | 'locked';
  remainingSeconds: number;
}

export function computeIdleLockState(
  lastActivityMs: number,
  nowMs: number,
  timeoutMinutes: number,
  warningWindowSec = 15
): IdleLockEvaluation {
  if (!Number.isFinite(timeoutMinutes) || timeoutMinutes <= 0) {
    return { status: 'disabled', remainingSeconds: 0 };
  }
  const timeoutMs = timeoutMinutes * 60 * 1000;
  const elapsedMs = Math.max(0, nowMs - lastActivityMs);
  const remainingMs = timeoutMs - elapsedMs;
  if (remainingMs <= 0) {
    return { status: 'locked', remainingSeconds: 0 };
  }
  const remainingSeconds = Math.ceil(remainingMs / 1000);
  if (remainingSeconds <= warningWindowSec) {
    return { status: 'warning', remainingSeconds };
  }
  return { status: 'active', remainingSeconds };
}

// PRD POS-01 & TDD §6.3: 5 failed PIN attempts -> 5-minute offline lockout per user on device
const PIN_MAX_FAILS = 5;
const PIN_LOCK_MS = 5 * 60 * 1000;

interface PinLockState {
  fails: number;
  lockedUntilMs: number;
}

export async function checkPinLockout(
  userId: string,
  nowMs = Date.now()
): Promise<{ locked: boolean; remainingSeconds: number; fails: number }> {
  const rec = await getMeta<PinLockState>(`pinLock:${userId}`, { fails: 0, lockedUntilMs: 0 });
  if (rec.lockedUntilMs > nowMs) {
    return {
      locked: true,
      remainingSeconds: Math.ceil((rec.lockedUntilMs - nowMs) / 1000),
      fails: rec.fails,
    };
  }
  return { locked: false, remainingSeconds: 0, fails: rec.fails };
}

export async function recordPinAttempt(
  userId: string,
  success: boolean,
  nowMs = Date.now()
): Promise<{ locked: boolean; remainingSeconds: number; fails: number }> {
  const key = `pinLock:${userId}`;
  if (success) {
    await setMeta(key, { fails: 0, lockedUntilMs: 0 });
    return { locked: false, remainingSeconds: 0, fails: 0 };
  }
  const prev = await getMeta<PinLockState>(key, { fails: 0, lockedUntilMs: 0 });
  const baseFails = prev.lockedUntilMs > 0 && prev.lockedUntilMs <= nowMs ? 0 : prev.fails;
  const fails = baseFails + 1;
  const lockedUntilMs = fails >= PIN_MAX_FAILS ? nowMs + PIN_LOCK_MS : 0;
  await setMeta(key, { fails, lockedUntilMs });
  return {
    locked: lockedUntilMs > nowMs,
    remainingSeconds: lockedUntilMs > nowMs ? Math.ceil((lockedUntilMs - nowMs) / 1000) : 0,
    fails,
  };
}

export async function ensureLocalSeed(): Promise<void> {
  if (IS_DEMO_MODE) {
    const existingUsers = await posDb.users.toArray();
    const hasLegacyIds = existingUsers.some((u) => u.id.startsWith('11111111-'));
    if (existingUsers.length === 0 || hasLegacyIds) {
      if (hasLegacyIds) await posDb.users.clear();
      await posDb.users.bulkPut(DEFAULT_USERS);
    }
    const existingMenus = await posDb.menuItems.toArray();
    const hasLegacyMenus = existingMenus.some((m) => m.id.startsWith('22222222-'));
    if (existingMenus.length === 0 || hasLegacyMenus) {
      if (hasLegacyMenus) await posDb.menuItems.clear();
      await posDb.menuItems.bulkPut(DEFAULT_MENUS);
    } else {
      const legacyJpgMenus = existingMenus.filter(
        (m) => typeof m.image === 'string' && m.image.startsWith('/images/') && m.image.endsWith('.jpg')
      );
      if (legacyJpgMenus.length > 0) {
        await posDb.menuItems.bulkPut(
          legacyJpgMenus.map((m) => ({ ...m, image: m.image!.replace(/\.jpg$/i, '.webp') }))
        );
      }
    }
    if ((await posDb.playTables.count()) === 0) {
      await posDb.playTables.bulkPut(DEFAULT_TABLES);
    }
    if ((await posDb.ratePlans.count()) === 0) {
      await posDb.ratePlans.bulkPut(DEFAULT_RATE_PLANS);
    }
  }
  const existingSeq = await posDb.meta.get('lastSeq');
  if (!existingSeq) {
    await posDb.meta.bulkPut([
      { key: 'lastSeq', value: 0 },
      { key: 'pullCursor', value: 0 },
      { key: 'skewMs', value: 0 },
      { key: 'deviceToken', value: IS_DEMO_MODE ? 'cc-demo-device-token-01' : '' },
      { key: 'deviceName', value: IS_DEMO_MODE ? 'Tab Kasir #01' : 'Perangkat Kasir' },
      { key: 'theme', value: 'night' },
      { key: 'simulateOffline', value: false },
    ]);
  } else if (IS_DEMO_MODE) {
    const curToken = await getMeta<string>('deviceToken', '');
    if (!curToken) {
      await setMeta('deviceToken', 'cc-demo-device-token-01');
    }
  }
}

export interface PrunePosDbOptions {
  outboxRetentionDays?: number;
  orderRetentionDays?: number;
  shiftRetentionDays?: number;
  maxAppliedOutbox?: number;
  nowMs?: number;
}

export interface PrunePosDbSummary {
  deletedOutbox: number;
  deletedOrders: number;
  deletedShifts: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;

export interface PosPruningPlan {
  outboxIdsToDelete: string[];
  orderIdsToDelete: string[];
  shiftIdsToDelete: string[];
}

export function computePosPruningPlan(
  snapshot: {
    outbox: OutboxMutation[];
    shifts: LocalShift[];
    orders: LocalOrder[];
  },
  options: PrunePosDbOptions = {}
): PosPruningPlan {
  const nowMs = options.nowMs ?? Date.now();
  const outboxCutoffIso = new Date(
    nowMs - (options.outboxRetentionDays ?? 7) * DAY_MS
  ).toISOString();
  const orderCutoffIso = new Date(
    nowMs - (options.orderRetentionDays ?? 14) * DAY_MS
  ).toISOString();
  const shiftCutoffIso = new Date(
    nowMs - (options.shiftRetentionDays ?? 30) * DAY_MS
  ).toISOString();
  const maxAppliedOutbox = options.maxAppliedOutbox ?? 200;

  const protectedOrderIds = new Set<string>();
  const protectedShiftIds = new Set<string>();

  for (const m of snapshot.outbox) {
    if (m.status === 'pending' || m.status === 'rejected') {
      const p = m.payload as { orderId?: string; shiftId?: string };
      if (typeof p?.orderId === 'string') protectedOrderIds.add(p.orderId);
      if (typeof p?.shiftId === 'string') protectedShiftIds.add(p.shiftId);
    }
  }

  const appliedOrDup = snapshot.outbox
    .filter((m) => m.status === 'applied' || m.status === 'duplicate')
    .sort((a, b) => b.seq - a.seq);

  const outboxIdsToDelete: string[] = [];
  for (let i = 0; i < appliedOrDup.length; i++) {
    const item = appliedOrDup[i]!;
    if (i >= maxAppliedOutbox || item.createdAt < outboxCutoffIso) {
      outboxIdsToDelete.push(item.mutationId);
    }
  }

  for (const sh of snapshot.shifts) {
    if (sh.closedAt === null) {
      protectedShiftIds.add(sh.id);
    }
  }
  const latestClosedShift = snapshot.shifts
    .filter((sh) => sh.closedAt !== null)
    .sort((a, b) => (b.closedAt ?? '').localeCompare(a.closedAt ?? ''))[0];
  if (latestClosedShift) {
    protectedShiftIds.add(latestClosedShift.id);
  }

  const orderIdsToDelete: string[] = [];
  const remainingOrderShiftIds = new Set<string>();

  for (const ord of snapshot.orders) {
    const canDelete =
      (ord.status === 'paid' || ord.status === 'void') &&
      ord.createdAt < orderCutoffIso &&
      !protectedOrderIds.has(ord.id) &&
      !protectedShiftIds.has(ord.shiftId);

    if (canDelete) {
      orderIdsToDelete.push(ord.id);
    } else {
      remainingOrderShiftIds.add(ord.shiftId);
    }
  }

  const shiftIdsToDelete: string[] = [];
  for (const sh of snapshot.shifts) {
    if (
      sh.closedAt !== null &&
      sh.closedAt < shiftCutoffIso &&
      !protectedShiftIds.has(sh.id) &&
      !remainingOrderShiftIds.has(sh.id)
    ) {
      shiftIdsToDelete.push(sh.id);
    }
  }

  return { outboxIdsToDelete, orderIdsToDelete, shiftIdsToDelete };
}

/**
 * Safely prunes historical settled local POS records from IndexedDB for multi-month operation.
 * Never deletes pending/rejected outbox entries, open orders, active shifts, or the latest closed shift.
 */
export async function pruneLocalPosDatabase(
  options: PrunePosDbOptions = {}
): Promise<PrunePosDbSummary> {
  const [allOutbox, allShifts, allOrders] = await Promise.all([
    posDb.outbox.toArray(),
    posDb.shifts.toArray(),
    posDb.orders.toArray(),
  ]);

  const plan = computePosPruningPlan(
    { outbox: allOutbox, shifts: allShifts, orders: allOrders },
    options
  );

  if (plan.outboxIdsToDelete.length > 0) {
    await posDb.outbox.bulkDelete(plan.outboxIdsToDelete);
  }
  if (plan.orderIdsToDelete.length > 0) {
    await posDb.orders.bulkDelete(plan.orderIdsToDelete);
  }
  if (plan.shiftIdsToDelete.length > 0) {
    await posDb.shifts.bulkDelete(plan.shiftIdsToDelete);
  }

  return {
    deletedOutbox: plan.outboxIdsToDelete.length,
    deletedOrders: plan.orderIdsToDelete.length,
    deletedShifts: plan.shiftIdsToDelete.length,
  };
}
