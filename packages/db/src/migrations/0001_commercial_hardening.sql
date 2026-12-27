-- 0001_commercial_hardening.sql
-- Incremental idempotent migration for dual-mode billiard packages, menu photos,
-- scrypt password hashes, session invalidation versions, and shift cash movements/handover.

ALTER TABLE table_sessions
  ADD COLUMN IF NOT EXISTS planned_minutes INTEGER CHECK (planned_minutes IS NULL OR planned_minutes > 0);

ALTER TABLE menu_items
  ADD COLUMN IF NOT EXISTS image_url TEXT;

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS password_hash TEXT;

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS session_version INTEGER NOT NULL DEFAULT 1;

ALTER TABLE shifts
  ADD COLUMN IF NOT EXISTS left_in_drawer INTEGER CHECK (left_in_drawer IS NULL OR left_in_drawer >= 0);

ALTER TABLE shifts
  ADD COLUMN IF NOT EXISTS cash_drop INTEGER CHECK (cash_drop IS NULL OR cash_drop >= 0);

CREATE TABLE IF NOT EXISTS shift_cash_movements (
  id UUID PRIMARY KEY,
  shift_id UUID NOT NULL REFERENCES shifts(id),
  user_id UUID NOT NULL REFERENCES users(id),
  type TEXT NOT NULL CHECK (type IN ('in', 'out')),
  amount INTEGER NOT NULL CHECK (amount > 0),
  reason TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS shift_cash_movements_shift_idx
  ON shift_cash_movements(shift_id, created_at);
