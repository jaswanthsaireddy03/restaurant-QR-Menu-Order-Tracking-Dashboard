-- Migration 0004: Reconcile order_date where testOrderDate caused future/mismatched dates vs created_at,
-- normalize updated_at to ISO-8601 UTC, and ensure daily_type_counters reflects existing orders.

-- 1. Reconcile order_date to the actual Asia/Kolkata (UTC+05:30) date of created_at
-- ONLY for rows where order_date is strictly after the IST date of created_at (e.g., 2026-12-25/26 vs 2026-12-15).
UPDATE orders
SET order_date = date(replace(substr(created_at, 1, 19), 'T', ' '), '+5 hours', '+30 minutes')
WHERE created_at LIKE '____-__-__T%Z'
  AND order_date > date(replace(substr(created_at, 1, 19), 'T', ' '), '+5 hours', '+30 minutes');

-- 2. Normalize space-separated SQLite datetime('now') values in updated_at to ISO-8601 UTC with 'Z'
UPDATE orders
SET updated_at = substr(updated_at, 1, 10) || 'T' || substr(updated_at, 12, 8) || '.000Z'
WHERE length(updated_at) = 19
  AND updated_at LIKE '____-__-__ __:__:__';

-- 3. Ensure daily_type_counters has accurate sequence floors for reconciled dates
INSERT INTO daily_type_counters (order_date, order_type, last_seq, updated_at)
SELECT order_date, order_type, COUNT(*), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
FROM orders
GROUP BY order_date, order_type
ON CONFLICT(order_date, order_type) DO UPDATE SET
  last_seq = MAX(daily_type_counters.last_seq, excluded.last_seq),
  updated_at = excluded.updated_at;
