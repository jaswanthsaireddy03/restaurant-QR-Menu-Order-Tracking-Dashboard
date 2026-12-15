-- Migration 0005: Preserve original completion history, support reopen/re-completion tracking,
-- and support per-item customizations/add-ons.

ALTER TABLE order_items ADD COLUMN customizations TEXT NOT NULL DEFAULT '';

ALTER TABLE orders ADD COLUMN first_completed_at TEXT;
ALTER TABLE orders ADD COLUMN reopened_at TEXT;
ALTER TABLE orders ADD COLUMN reopen_count INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS order_completion_history (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL CHECK(event_type IN ('completed', 'reopened', 'edited')),
  previous_status TEXT NOT NULL DEFAULT '',
  new_status TEXT NOT NULL DEFAULT '',
  event_at TEXT NOT NULL,
  event_date TEXT NOT NULL,
  event_time TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_order_history_order_id
  ON order_completion_history(order_id, event_at DESC);

-- Backfill first_completed_at for all already-completed orders without modifying original timestamps
UPDATE orders
SET first_completed_at = completed_at
WHERE order_status = 'Completed'
  AND completed_at IS NOT NULL
  AND first_completed_at IS NULL;

-- Backfill initial completion history entries for existing completed orders
INSERT OR IGNORE INTO order_completion_history (
  id, order_id, event_type, previous_status, new_status, event_at, event_date, event_time, notes
)
SELECT
  'hist-init-' || id,
  id,
  'completed',
  'Active',
  'Completed',
  COALESCE(completed_at, updated_at),
  CASE WHEN completed_date != '' THEN completed_date ELSE order_date END,
  CASE WHEN completed_time != '' THEN completed_time ELSE order_time END,
  'Initial completion record'
FROM orders
WHERE order_status = 'Completed';
