import {
  pgEnum,
  pgTable,
  uuid,
  text,
  integer,
  bigint,
  boolean,
  timestamp,
  jsonb,
  doublePrecision,
  uniqueIndex,
  index,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';

export const userRoleEnum = pgEnum('user_role', ['owner', 'manager', 'cashier', 'kitchen']);
export const orderTypeEnum = pgEnum('order_type', ['dine_in', 'takeaway', 'table_play']);
export const orderStatusEnum = pgEnum('order_status', ['open', 'paid', 'void']);
export const itemStatusEnum = pgEnum('item_status', ['active', 'void']);
export const paymentMethodEnum = pgEnum('payment_method', ['cash', 'qris', 'transfer', 'debit']);
export const dayTypeEnum = pgEnum('day_type', ['weekday', 'weekend', 'all']);
export const taxCategoryEnum = pgEnum('tax_category', ['fnb', 'hiburan', 'hiburan_khusus']);
export const stockMovementTypeEnum = pgEnum('stock_movement_type', [
  'purchase',
  'sale',
  'void_return',
  'waste',
  'adjustment',
]);
export const mutationStatusEnum = pgEnum('mutation_status', ['applied', 'rejected']);
export const tableTypeEnum = pgEnum('table_type', ['regular', 'vip']);

export const settings = pgTable('settings', {
  key: text('key').primaryKey(),
  value: jsonb('value').notNull(),
  version: integer('version').notNull().default(1),
});

export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey(),
    name: text('name').notNull().unique(),
    role: userRoleEnum('role').notNull(),
    email: text('email').unique(),
    passwordHash: text('password_hash'),
    pinVerifier: text('pin_verifier'),
    pinProofSalt: text('pin_proof_salt'),
    pinProofKey: text('pin_proof_key'),
    previousPinProofKey: text('previous_pin_proof_key'),
    sessionVersion: integer('session_version').notNull().default(1),
    active: boolean('active').notNull().default(true),
    deactivatedAt: timestamp('deactivated_at', { withTimezone: true }),
    version: integer('version').notNull().default(1),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('users_email_lower_idx')
      .on(sql`LOWER(${t.email})`)
      .where(sql`${t.email} IS NOT NULL`),
  ]
);

export const devices = pgTable('devices', {
  id: uuid('id').primaryKey(),
  name: text('name').notNull(),
  tokenHash: text('token_hash').notNull().unique(),
  lastSeq: bigint('last_seq', { mode: 'number' }).notNull().default(0),
  lastSeenAt: timestamp('last_seen_at', { withTimezone: true }),
  pendingCount: integer('pending_count').notNull().default(0),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
  createdBy: uuid('created_by').references(() => users.id),
});

export const menuItems = pgTable(
  'menu_items',
  {
    id: uuid('id').primaryKey(),
    category: text('category').notNull(),
    name: text('name').notNull(),
    price: integer('price').notNull(),
    taxCategory: taxCategoryEnum('tax_category').notNull().default('fnb'),
    imageUrl: text('image_url'),
    active: boolean('active').notNull().default(true),
    version: integer('version').notNull().default(1),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('menu_items_version_idx').on(t.version)]
);

export const ingredients = pgTable('ingredients', {
  id: uuid('id').primaryKey(),
  name: text('name').notNull().unique(),
  baseUnit: text('base_unit').notNull(),
  avgCostPer1000: integer('avg_cost_per_1000').notNull(),
  minStock: doublePrecision('min_stock').notNull().default(0),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
});

export const recipeLines = pgTable(
  'recipe_lines',
  {
    id: uuid('id').primaryKey(),
    menuItemId: uuid('menu_item_id')
      .notNull()
      .references(() => menuItems.id),
    ingredientId: uuid('ingredient_id')
      .notNull()
      .references(() => ingredients.id),
    qty: doublePrecision('qty').notNull(),
  },
  (t) => [
    uniqueIndex('recipe_lines_menu_ing_uidx').on(t.menuItemId, t.ingredientId),
    index('recipe_lines_ingredient_id_idx').on(t.ingredientId),
  ]
);

export const playTables = pgTable('play_tables', {
  id: uuid('id').primaryKey(),
  code: text('code').notNull().unique(),
  type: tableTypeEnum('type').notNull(),
  taxCategory: taxCategoryEnum('tax_category').notNull().default('hiburan'),
  relayId: text('relay_id'),
  active: boolean('active').notNull().default(true),
  version: integer('version').notNull().default(1),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
});

export const ratePlans = pgTable('rate_plans', {
  id: uuid('id').primaryKey(),
  name: text('name').notNull(),
  tableType: tableTypeEnum('table_type').notNull(),
  dayType: dayTypeEnum('day_type').notNull(),
  startTime: text('start_time').notNull(),
  endTime: text('end_time').notNull(),
  pricePerHour: integer('price_per_hour').notNull(),
  version: integer('version').notNull().default(1),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
});

export const shifts = pgTable(
  'shifts',
  {
    id: uuid('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    deviceId: uuid('device_id')
      .notNull()
      .references(() => devices.id),
    openedAt: timestamp('opened_at', { withTimezone: true }).notNull(),
    closedAt: timestamp('closed_at', { withTimezone: true }),
    openingCash: integer('opening_cash').notNull(),
    closingCash: integer('closing_cash'),
    leftInDrawer: integer('left_in_drawer'),
    cashDrop: integer('cash_drop'),
    closeNote: text('close_note'),
  },
  (t) => [
    uniqueIndex('shifts_one_open_per_device_uidx')
      .on(t.deviceId)
      .where(sql`${t.closedAt} IS NULL`),
  ]
);

export const shiftCashMovements = pgTable(
  'shift_cash_movements',
  {
    id: uuid('id').primaryKey(),
    shiftId: uuid('shift_id')
      .notNull()
      .references(() => shifts.id),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    type: text('type').notNull(),
    amount: integer('amount').notNull(),
    reason: text('reason').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (t) => [index('shift_cash_movements_shift_idx').on(t.shiftId, t.createdAt)]
);

export const orders = pgTable(
  'orders',
  {
    id: uuid('id').primaryKey(),
    shiftId: uuid('shift_id')
      .notNull()
      .references(() => shifts.id),
    deviceId: uuid('device_id')
      .notNull()
      .references(() => devices.id),
    type: orderTypeEnum('type').notNull(),
    dineInTable: text('dine_in_table'),
    status: orderStatusEnum('status').notNull().default('open'),
    subtotal: integer('subtotal').notNull(),
    discount: integer('discount').notNull().default(0),
    discountReason: text('discount_reason'),
    service: integer('service').notNull().default(0),
    tax: integer('tax').notNull().default(0),
    total: integer('total').notNull(),
    taxBreakdown: jsonb('tax_breakdown').notNull(),
    voidReason: text('void_reason'),
    voidedAt: timestamp('voided_at', { withTimezone: true }),
    voidedBy: uuid('voided_by').references(() => users.id),
    receiptToken: text('receipt_token').notNull().unique(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    paidAt: timestamp('paid_at', { withTimezone: true }),
    syncedAt: timestamp('synced_at', { withTimezone: true }).notNull().defaultNow(),
    version: integer('version').notNull().default(1),
  },
  (t) => [
    index('orders_created_at_idx').on(t.createdAt),
    index('orders_created_id_idx').on(t.createdAt, t.id),
    index('orders_shift_id_idx').on(t.shiftId),
    index('orders_status_idx').on(t.status),
  ]
);

export const orderItems = pgTable(
  'order_items',
  {
    id: uuid('id').primaryKey(),
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id),
    menuItemId: uuid('menu_item_id')
      .notNull()
      .references(() => menuItems.id),
    nameSnapshot: text('name_snapshot').notNull(),
    taxCategory: taxCategoryEnum('tax_category').notNull(),
    qty: integer('qty').notNull(),
    unitPrice: integer('unit_price').notNull(),
    unitCost: integer('unit_cost').notNull(),
    status: itemStatusEnum('status').notNull().default('active'),
    voidReason: text('void_reason'),
  },
  (t) => [
    index('order_items_order_id_idx').on(t.orderId),
    index('order_items_menu_item_id_idx').on(t.menuItemId),
  ]
);

export const payments = pgTable(
  'payments',
  {
    id: uuid('id').primaryKey(),
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id),
    shiftId: uuid('shift_id')
      .notNull()
      .references(() => shifts.id),
    method: paymentMethodEnum('method').notNull(),
    amount: integer('amount').notNull(),
    tendered: integer('tendered'),
    reference: text('reference'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
  },
  (t) => [
    index('payments_shift_id_idx').on(t.shiftId),
    index('payments_order_id_idx').on(t.orderId),
  ]
);

export const tableSessions = pgTable(
  'table_sessions',
  {
    id: uuid('id').primaryKey(),
    tableId: uuid('table_id')
      .notNull()
      .references(() => playTables.id),
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id),
    taxCategory: taxCategoryEnum('tax_category').notNull().default('hiburan'),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull(),
    endedAt: timestamp('ended_at', { withTimezone: true }),
    plannedMinutes: integer('planned_minutes'),
    amount: integer('amount').notNull().default(0),
    rateBreakdown: jsonb('rate_breakdown').notNull(),
  },
  (t) => [
    uniqueIndex('table_sessions_one_active_per_table_uidx')
      .on(t.tableId)
      .where(sql`${t.endedAt} IS NULL`),
    index('table_sessions_order_id_idx').on(t.orderId),
    index('table_sessions_started_at_idx').on(t.startedAt),
  ]
);

export const stockMovements = pgTable(
  'stock_movements',
  {
    id: uuid('id').primaryKey(),
    ingredientId: uuid('ingredient_id')
      .notNull()
      .references(() => ingredients.id),
    orderId: uuid('order_id').references(() => orders.id),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    type: stockMovementTypeEnum('type').notNull(),
    qty: doublePrecision('qty').notNull(),
    unitCostPer1000: integer('unit_cost_per_1000'),
    note: text('note'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
  },
  (t) => [
    index('stock_movements_ing_created_idx').on(t.ingredientId, t.createdAt),
    index('stock_movements_ing_created_id_idx').on(t.ingredientId, t.createdAt, t.id),
    index('stock_movements_order_id_idx')
      .on(t.orderId)
      .where(sql`${t.orderId} IS NOT NULL`),
  ]
);

export const activityLogs = pgTable(
  'activity_logs',
  {
    id: uuid('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    approverUserId: uuid('approver_user_id').references(() => users.id),
    action: text('action').notNull(),
    entity: text('entity').notNull(),
    entityId: text('entity_id').notNull(),
    payload: jsonb('payload').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('activity_logs_entity_idx').on(t.entity, t.entityId),
    index('activity_logs_created_at_idx').on(t.createdAt),
    index('activity_logs_created_id_idx').on(t.createdAt, t.id),
  ]
);

export const syncMutations = pgTable(
  'sync_mutations',
  {
    mutationId: uuid('mutation_id').primaryKey(),
    deviceId: uuid('device_id')
      .notNull()
      .references(() => devices.id),
    seq: bigint('seq', { mode: 'number' }).notNull(),
    type: text('type').notNull(),
    actorUserId: uuid('actor_user_id')
      .notNull()
      .references(() => users.id),
    occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull(),
    payload: jsonb('payload').notNull(),
    status: mutationStatusEnum('status').notNull(),
    result: jsonb('result').notNull(),
    receivedAt: timestamp('received_at', { withTimezone: true }).notNull().defaultNow(),
    retryOf: uuid('retry_of'),
    skewAtCreationMs: integer('skew_at_creation_ms').notNull().default(0),
    approverUserId: uuid('approver_user_id').references(() => users.id),
  },
  (t) => [
    uniqueIndex('sync_mutations_device_seq_uidx').on(t.deviceId, t.seq),
    index('sync_mutations_device_status_received_idx').on(t.deviceId, t.status, t.receivedAt),
  ]
);
