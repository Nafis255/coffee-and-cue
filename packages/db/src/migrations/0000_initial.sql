-- Initial PostgreSQL 16 schema for Coffee & Cue Makassar (TDD §2.6, §7.1, §7.2)

CREATE TYPE user_role AS ENUM ('owner', 'manager', 'cashier', 'kitchen');
CREATE TYPE order_type AS ENUM ('dine_in', 'takeaway', 'table_play');
CREATE TYPE order_status AS ENUM ('open', 'paid', 'void');
CREATE TYPE item_status AS ENUM ('active', 'void');
CREATE TYPE payment_method AS ENUM ('cash', 'qris', 'transfer', 'debit');
CREATE TYPE day_type AS ENUM ('weekday', 'weekend', 'all');
CREATE TYPE tax_category AS ENUM ('fnb', 'hiburan', 'hiburan_khusus');
CREATE TYPE stock_movement_type AS ENUM ('purchase', 'sale', 'void_return', 'waste', 'adjustment');
CREATE TYPE mutation_status AS ENUM ('applied', 'rejected');
CREATE TYPE table_type AS ENUM ('regular', 'vip');

CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value JSONB NOT NULL,
  version INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE users (
  id UUID PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  role user_role NOT NULL,
  email TEXT UNIQUE,
  password_hash TEXT,
  pin_verifier TEXT,
  pin_proof_salt TEXT,
  pin_proof_key TEXT,
  previous_pin_proof_key TEXT,
  session_version INTEGER NOT NULL DEFAULT 1,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  deactivated_at TIMESTAMPTZ,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT users_admin_email_required CHECK (role NOT IN ('owner', 'manager') OR email IS NOT NULL)
);

CREATE TABLE devices (
  id UUID PRIMARY KEY,
  name TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  last_seq BIGINT NOT NULL DEFAULT 0,
  last_seen_at TIMESTAMPTZ,
  pending_count INTEGER NOT NULL DEFAULT 0,
  revoked_at TIMESTAMPTZ,
  created_by UUID REFERENCES users(id)
);

CREATE TABLE menu_items (
  id UUID PRIMARY KEY,
  category TEXT NOT NULL,
  name TEXT NOT NULL,
  price INTEGER NOT NULL CHECK (price >= 0),
  tax_category tax_category NOT NULL DEFAULT 'fnb',
  image_url TEXT,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  version INTEGER NOT NULL DEFAULT 1,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX menu_items_version_idx ON menu_items(version);

CREATE TABLE ingredients (
  id UUID PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  base_unit TEXT NOT NULL CHECK (base_unit IN ('g', 'ml', 'pcs')),
  avg_cost_per_1000 INTEGER NOT NULL CHECK (avg_cost_per_1000 >= 0),
  min_stock DOUBLE PRECISION NOT NULL DEFAULT 0 CHECK (min_stock >= 0),
  deleted_at TIMESTAMPTZ
);

CREATE TABLE recipe_lines (
  id UUID PRIMARY KEY,
  menu_item_id UUID NOT NULL REFERENCES menu_items(id),
  ingredient_id UUID NOT NULL REFERENCES ingredients(id),
  qty DOUBLE PRECISION NOT NULL CHECK (qty > 0),
  UNIQUE (menu_item_id, ingredient_id)
);

CREATE TABLE play_tables (
  id UUID PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  type table_type NOT NULL,
  tax_category tax_category NOT NULL DEFAULT 'hiburan',
  relay_id TEXT,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  version INTEGER NOT NULL DEFAULT 1,
  deleted_at TIMESTAMPTZ
);

CREATE TABLE rate_plans (
  id UUID PRIMARY KEY,
  name TEXT NOT NULL,
  table_type table_type NOT NULL,
  day_type day_type NOT NULL,
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL,
  price_per_hour INTEGER NOT NULL CHECK (price_per_hour >= 0),
  version INTEGER NOT NULL DEFAULT 1,
  deleted_at TIMESTAMPTZ
);

CREATE TABLE shifts (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id),
  device_id UUID NOT NULL REFERENCES devices(id),
  opened_at TIMESTAMPTZ NOT NULL,
  closed_at TIMESTAMPTZ,
  opening_cash INTEGER NOT NULL CHECK (opening_cash >= 0),
  closing_cash INTEGER CHECK (closing_cash IS NULL OR closing_cash >= 0),
  left_in_drawer INTEGER CHECK (left_in_drawer IS NULL OR left_in_drawer >= 0),
  cash_drop INTEGER CHECK (cash_drop IS NULL OR cash_drop >= 0),
  close_note TEXT,
  CONSTRAINT shifts_closed_after_opened CHECK (closed_at IS NULL OR closed_at >= opened_at)
);
CREATE UNIQUE INDEX shifts_one_open_per_device_uidx ON shifts(device_id) WHERE closed_at IS NULL;

CREATE TABLE shift_cash_movements (
  id UUID PRIMARY KEY,
  shift_id UUID NOT NULL REFERENCES shifts(id),
  user_id UUID NOT NULL REFERENCES users(id),
  type TEXT NOT NULL CHECK (type IN ('in', 'out')),
  amount INTEGER NOT NULL CHECK (amount > 0),
  reason TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ
);
CREATE INDEX shift_cash_movements_shift_idx ON shift_cash_movements(shift_id, created_at);

CREATE TABLE orders (
  id UUID PRIMARY KEY,
  shift_id UUID NOT NULL REFERENCES shifts(id),
  device_id UUID NOT NULL REFERENCES devices(id),
  type order_type NOT NULL,
  dine_in_table TEXT,
  status order_status NOT NULL DEFAULT 'open',
  subtotal INTEGER NOT NULL CHECK (subtotal >= 0),
  discount INTEGER NOT NULL DEFAULT 0 CHECK (discount >= 0),
  discount_reason TEXT,
  service INTEGER NOT NULL DEFAULT 0 CHECK (service >= 0),
  tax INTEGER NOT NULL DEFAULT 0 CHECK (tax >= 0),
  total INTEGER NOT NULL CHECK (total >= 0),
  tax_breakdown JSONB NOT NULL,
  void_reason TEXT,
  voided_at TIMESTAMPTZ,
  voided_by UUID REFERENCES users(id),
  receipt_token TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL,
  paid_at TIMESTAMPTZ,
  synced_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  version INTEGER NOT NULL DEFAULT 1,
  CONSTRAINT orders_discount_le_subtotal CHECK (discount <= subtotal),
  CONSTRAINT orders_total_equation CHECK (total = subtotal - discount + service + tax),
  CONSTRAINT orders_discount_reason_required CHECK (discount = 0 OR discount_reason IS NOT NULL),
  CONSTRAINT orders_void_reason_required CHECK (status <> 'void' OR void_reason IS NOT NULL)
);
CREATE INDEX orders_created_at_idx ON orders(created_at);
CREATE INDEX orders_shift_id_idx ON orders(shift_id);
CREATE INDEX orders_status_idx ON orders(status);

CREATE TABLE order_items (
  id UUID PRIMARY KEY,
  order_id UUID NOT NULL REFERENCES orders(id),
  menu_item_id UUID NOT NULL REFERENCES menu_items(id),
  name_snapshot TEXT NOT NULL,
  tax_category tax_category NOT NULL,
  qty INTEGER NOT NULL CHECK (qty > 0),
  unit_price INTEGER NOT NULL CHECK (unit_price >= 0),
  unit_cost INTEGER NOT NULL CHECK (unit_cost >= 0),
  status item_status NOT NULL DEFAULT 'active',
  void_reason TEXT,
  CONSTRAINT order_items_void_reason_required CHECK (status <> 'void' OR void_reason IS NOT NULL)
);

CREATE TABLE payments (
  id UUID PRIMARY KEY,
  order_id UUID NOT NULL REFERENCES orders(id),
  shift_id UUID NOT NULL REFERENCES shifts(id),
  method payment_method NOT NULL,
  amount INTEGER NOT NULL CHECK (amount > 0),
  tendered INTEGER CHECK (tendered IS NULL OR tendered >= amount),
  reference TEXT,
  created_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX payments_shift_id_idx ON payments(shift_id);

CREATE TABLE table_sessions (
  id UUID PRIMARY KEY,
  table_id UUID NOT NULL REFERENCES play_tables(id),
  order_id UUID NOT NULL REFERENCES orders(id),
  tax_category tax_category NOT NULL DEFAULT 'hiburan',
  started_at TIMESTAMPTZ NOT NULL,
  ended_at TIMESTAMPTZ,
  planned_minutes INTEGER CHECK (planned_minutes IS NULL OR planned_minutes > 0),
  amount INTEGER NOT NULL DEFAULT 0 CHECK (amount >= 0),
  rate_breakdown JSONB NOT NULL,
  CONSTRAINT table_sessions_ended_after_started CHECK (ended_at IS NULL OR ended_at >= started_at)
);
CREATE UNIQUE INDEX table_sessions_one_active_per_table_uidx ON table_sessions(table_id) WHERE ended_at IS NULL;

CREATE TABLE stock_movements (
  id UUID PRIMARY KEY,
  ingredient_id UUID NOT NULL REFERENCES ingredients(id),
  order_id UUID REFERENCES orders(id),
  user_id UUID NOT NULL REFERENCES users(id),
  type stock_movement_type NOT NULL,
  qty DOUBLE PRECISION NOT NULL,
  unit_cost_per_1000 INTEGER CHECK (unit_cost_per_1000 IS NULL OR unit_cost_per_1000 >= 0),
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL,
  CONSTRAINT stock_movements_qty_sign CHECK (
    (type IN ('purchase', 'void_return') AND qty > 0) OR
    (type IN ('sale', 'waste') AND qty < 0) OR
    (type = 'adjustment' AND qty <> 0)
  ),
  CONSTRAINT stock_movements_purchase_cost_required CHECK (type <> 'purchase' OR unit_cost_per_1000 IS NOT NULL),
  CONSTRAINT stock_movements_order_required CHECK (type NOT IN ('sale', 'void_return') OR order_id IS NOT NULL)
);
CREATE INDEX stock_movements_ing_created_idx ON stock_movements(ingredient_id, created_at);

CREATE TABLE activity_logs (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id),
  approver_user_id UUID REFERENCES users(id),
  action TEXT NOT NULL,
  entity TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  payload JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX activity_logs_entity_idx ON activity_logs(entity, entity_id);
CREATE INDEX activity_logs_created_at_idx ON activity_logs(created_at);

CREATE TABLE sync_mutations (
  mutation_id UUID PRIMARY KEY,
  device_id UUID NOT NULL REFERENCES devices(id),
  seq BIGINT NOT NULL,
  type TEXT NOT NULL,
  actor_user_id UUID NOT NULL REFERENCES users(id),
  occurred_at TIMESTAMPTZ NOT NULL,
  payload JSONB NOT NULL,
  status mutation_status NOT NULL,
  result JSONB NOT NULL,
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  retry_of UUID,
  skew_at_creation_ms INTEGER NOT NULL DEFAULT 0,
  approver_user_id UUID REFERENCES users(id),
  UNIQUE (device_id, seq)
);
