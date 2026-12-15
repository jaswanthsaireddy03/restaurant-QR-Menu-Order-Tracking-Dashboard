-- Migration 0006: Deduplicate daily_order_number within any (order_date, order_type) group
-- that had collisions after date reconciliation, enforce uniqueness with a UNIQUE index,
-- and sync daily_type_counters to the max sequence per (order_date, order_type).

-- 1. Re-sequence only (order_date, order_type) groups that contain duplicate daily_order_number values
UPDATE orders
SET daily_order_number = printf('%03d', (
  SELECT COUNT(*)
  FROM orders o2
  WHERE o2.order_date = orders.order_date
    AND o2.order_type = orders.order_type
    AND (
      o2.created_at < orders.created_at
      OR (o2.created_at = orders.created_at AND o2.rowid <= orders.rowid)
    )
))
WHERE (order_date, order_type) IN (
  SELECT order_date, order_type
  FROM orders
  GROUP BY order_date, order_type
  HAVING COUNT(*) != COUNT(DISTINCT daily_order_number)
);

-- 2. Enforce uniqueness of daily_order_number per (order_date, order_type) at the database level
CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_unique_daily_seq
  ON orders(order_date, order_type, daily_order_number);

-- 3. Keep daily_type_counters aligned with the highest assigned daily sequence per (order_date, order_type)
INSERT INTO daily_type_counters (order_date, order_type, last_seq, updated_at)
SELECT
  order_date,
  order_type,
  MAX(CAST(daily_order_number AS INTEGER)),
  strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
FROM orders
GROUP BY order_date, order_type
ON CONFLICT(order_date, order_type) DO UPDATE SET
  last_seq = MAX(daily_type_counters.last_seq, excluded.last_seq),
  updated_at = excluded.updated_at;
