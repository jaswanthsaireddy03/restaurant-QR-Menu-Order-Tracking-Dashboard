-- Migration 0003: Independent daily resetting order counters per order type

CREATE TABLE IF NOT EXISTS daily_type_counters (
  order_date TEXT NOT NULL,
  order_type TEXT NOT NULL,
  last_seq INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (order_date, order_type)
);

-- Preserve all existing order records and seed counters per (order_date, order_type)
INSERT OR IGNORE INTO daily_type_counters (order_date, order_type, last_seq)
SELECT order_date, order_type, COUNT(*)
FROM orders
GROUP BY order_date, order_type;
