-- Migration 0002: Daily resetting order number counter + completion timestamps

CREATE TABLE IF NOT EXISTS daily_counters (
  order_date TEXT PRIMARY KEY,
  last_seq INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

ALTER TABLE orders ADD COLUMN daily_order_number TEXT NOT NULL DEFAULT '';
ALTER TABLE orders ADD COLUMN completed_at TEXT;
ALTER TABLE orders ADD COLUMN completed_date TEXT NOT NULL DEFAULT '';
ALTER TABLE orders ADD COLUMN completed_time TEXT NOT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS idx_orders_completed_at ON orders(completed_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_daily_number ON orders(order_date, daily_order_number);

-- Backfill existing historical orders so none are left blank and their numbers remain stable
UPDATE orders
SET daily_order_number = printf('%03d', (
  SELECT COUNT(*)
  FROM orders o2
  WHERE o2.order_date = orders.order_date
    AND (o2.created_at < orders.created_at OR (o2.created_at = orders.created_at AND o2.rowid <= orders.rowid))
))
WHERE daily_order_number = '';

-- Backfill completed_at / completed_date / completed_time for any already-completed orders
UPDATE orders
SET completed_at = COALESCE(completed_at, updated_at),
    completed_date = CASE WHEN completed_date = '' THEN order_date ELSE completed_date END,
    completed_time = CASE WHEN completed_time = '' THEN order_time ELSE completed_time END
WHERE order_status = 'Completed';

-- Seed daily_counters from existing orders per date
INSERT OR IGNORE INTO daily_counters (order_date, last_seq)
SELECT order_date, COUNT(*)
FROM orders
GROUP BY order_date;
