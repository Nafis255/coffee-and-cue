-- 0003_performance_indexes.sql
-- Foreign-key & hot-query indexes for multi-month scale, case-insensitive login lookup,
-- keyset pagination on orders/activity_logs/stock_movements, and atomic master_version_seq.

CREATE INDEX IF NOT EXISTS order_items_order_id_idx
  ON order_items(order_id);

CREATE INDEX IF NOT EXISTS order_items_menu_item_id_idx
  ON order_items(menu_item_id);

CREATE INDEX IF NOT EXISTS payments_order_id_idx
  ON payments(order_id);

CREATE INDEX IF NOT EXISTS table_sessions_order_id_idx
  ON table_sessions(order_id);

CREATE INDEX IF NOT EXISTS table_sessions_started_at_idx
  ON table_sessions(started_at);

CREATE INDEX IF NOT EXISTS stock_movements_order_id_idx
  ON stock_movements(order_id)
  WHERE order_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS stock_movements_ing_created_id_idx
  ON stock_movements(ingredient_id, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS sync_mutations_device_status_received_idx
  ON sync_mutations(device_id, status, received_at DESC);

CREATE INDEX IF NOT EXISTS recipe_lines_ingredient_id_idx
  ON recipe_lines(ingredient_id);

CREATE INDEX IF NOT EXISTS users_email_lower_idx
  ON users (LOWER(email))
  WHERE email IS NOT NULL;

CREATE INDEX IF NOT EXISTS activity_logs_created_id_idx
  ON activity_logs(created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS orders_created_id_idx
  ON orders(created_at DESC, id DESC);

CREATE SEQUENCE IF NOT EXISTS master_version_seq START WITH 1 INCREMENT BY 1;

SELECT setval(
  'master_version_seq',
  GREATEST(
    COALESCE((SELECT MAX(version) FROM menu_items), 1),
    COALESCE((SELECT MAX(version) FROM play_tables), 1),
    COALESCE((SELECT MAX(version) FROM rate_plans), 1),
    COALESCE((SELECT MAX(version) FROM users), 1),
    COALESCE((SELECT MAX(version) FROM settings), 1),
    1
  ),
  true
);
