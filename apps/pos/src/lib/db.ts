import Dexie, { type EntityTable } from 'dexie';
import type { OrderType, PaymentMethod, TaxCategory, UserRole } from '@coffee-and-cue/shared';
import type { TaxCategoryBreakdown } from '@coffee-and-cue/shared';

export interface LocalMeta {
  key: string;
  value: unknown;
}

export interface LocalUser {
  id: string;
  name: string;
  role: UserRole;
  pin: string;
  pinProofKey: string;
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
}

export interface LocalShift {
  id: string;
  userId: string;
  userName: string;
  openedAt: string;
  closedAt: string | null;
  openingCash: number;
  closingCash: number | null;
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
}

export type OutboxStatus = 'pending' | 'applied' | 'duplicate' | 'rejected';

export interface OutboxMutation {
  mutationId: string;
  seq: number;
  type: string;
  actorUserId: string;
  actorName: string;
  actorProof: string;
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
  shifts!: EntityTable<LocalShift, 'id'>;
  orders!: EntityTable<LocalOrder, 'id'>;
  outbox!: EntityTable<OutboxMutation, 'mutationId'>;

  constructor() {
    super('CoffeeAndCuePOS');
    this.version(1).stores({
      meta: 'key',
      users: 'id, role, active',
      menuItems: 'id, category, active',
      shifts: 'id, userId, openedAt, closedAt',
      orders: 'id, shiftId, status, createdAt',
      outbox: 'mutationId, seq, status, type, createdAt',
    });
  }
}

export const posDb = new PosDatabase();

const DEFAULT_USERS: LocalUser[] = [
  {
    id: '11111111-1111-4111-8111-111111111101',
    name: 'Rina Kasir',
    role: 'cashier',
    pin: '123456',
    pinProofKey: 'demo-kasir-proof-key',
    active: true,
  },
  {
    id: '11111111-1111-4111-8111-111111111102',
    name: 'Dimas Manajer',
    role: 'manager',
    pin: '222222',
    pinProofKey: 'demo-manajer-proof-key',
    active: true,
  },
  {
    id: '11111111-1111-4111-8111-111111111103',
    name: 'Nafis Owner',
    role: 'owner',
    pin: '111111',
    pinProofKey: 'demo-owner-proof-key',
    active: true,
  },
];

const DEFAULT_MENUS: LocalMenuItem[] = [
  { id: '22222222-2222-4222-8222-222222222201', category: 'Kopi Signature', name: 'Velvet Palm Espresso Latte', price: 28000, taxCategory: 'fnb', active: true, image: '/images/v2/hero-iced-palm-latte.jpg' },
  { id: '22222222-2222-4222-8222-222222222202', category: 'Kopi Signature', name: 'Artisan Caffè Latte', price: 32000, taxCategory: 'fnb', active: true, image: '/images/v2/hero-hot-rosetta-latte.jpg' },
  { id: '22222222-2222-4222-8222-222222222203', category: 'Kopi Signature', name: 'Cold Brew Citrus Tonic', price: 34000, taxCategory: 'fnb', active: true, image: '/images/drink-coldbrew-tonic.jpg' },
  { id: '22222222-2222-4222-8222-222222222204', category: 'Kopi Signature', name: 'Iced Toraja Americano', price: 24000, taxCategory: 'fnb', active: true, image: '/images/espresso-extraction.jpg' },
  { id: '22222222-2222-4222-8222-222222222205', category: 'Non-Kopi', name: 'Ceremonial Matcha Oat', price: 36000, taxCategory: 'fnb', active: true, image: '/images/v2/hero-matcha-cloud.jpg' },
  { id: '22222222-2222-4222-8222-222222222206', category: 'Non-Kopi', name: 'Spiced Lychee Jasmine', price: 26000, taxCategory: 'fnb', active: true, image: '/images/drink-coldbrew-tonic.jpg' },
  { id: '22222222-2222-4222-8222-222222222207', category: 'Non-Kopi', name: 'Belgian Dark Hazelnut', price: 32000, taxCategory: 'fnb', active: true, image: '/images/drink-velvet-latte.jpg' },
  { id: '22222222-2222-4222-8222-222222222208', category: 'Makanan', name: 'Nasi Goreng Cue Spesial', price: 42000, taxCategory: 'fnb', active: true, image: '/images/food-truffle-platter.jpg' },
  { id: '22222222-2222-4222-8222-222222222209', category: 'Makanan', name: 'Chicken Katsu Curry Rice', price: 46000, taxCategory: 'fnb', active: true, image: '/images/food-truffle-platter.jpg' },
  { id: '22222222-2222-4222-8222-222222222210', category: 'Cemilan', name: 'Classic Espresso Tiramisu', price: 38000, taxCategory: 'fnb', active: true, image: '/images/food-tiramisu.jpg' },
  { id: '22222222-2222-4222-8222-222222222211', category: 'Cemilan', name: 'Truffle Parmesan Fries', price: 28000, taxCategory: 'fnb', active: true, image: '/images/food-truffle-platter.jpg' },
  { id: '22222222-2222-4222-8222-222222222212', category: 'Cemilan', name: 'Lounge Billiard Platter', price: 54000, taxCategory: 'fnb', active: true, image: '/images/food-truffle-platter.jpg' },
];

export async function getMeta<T>(key: string, fallback: T): Promise<T> {
  const row = await posDb.meta.get(key);
  return row ? (row.value as T) : fallback;
}

export async function setMeta(key: string, value: unknown): Promise<void> {
  await posDb.meta.put({ key, value });
}

export async function ensureLocalSeed(): Promise<void> {
  const userCount = await posDb.users.count();
  if (userCount === 0) {
    await posDb.users.bulkPut(DEFAULT_USERS);
  }
  const existingMenus = await posDb.menuItems.toArray();
  if (existingMenus.length === 0 || existingMenus.some((m) => !m.image)) {
    await posDb.menuItems.bulkPut(DEFAULT_MENUS);
  }
  const existingSeq = await posDb.meta.get('lastSeq');
  if (!existingSeq) {
    await posDb.meta.bulkPut([
      { key: 'lastSeq', value: 0 },
      { key: 'pullCursor', value: 0 },
      { key: 'skewMs', value: 0 },
      { key: 'deviceName', value: 'POS Kasir Utama (Pettarani)' },
      { key: 'theme', value: 'night' },
      { key: 'simulateOffline', value: false },
    ]);
  }
}
