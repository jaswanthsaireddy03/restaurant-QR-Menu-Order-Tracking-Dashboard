-- Migration 0001: Initial D1 schema and default menu/admin seed

CREATE TABLE IF NOT EXISTS admin_users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS counters (
  key TEXT PRIMARY KEY,
  value INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS menu_categories (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  emoji TEXT NOT NULL DEFAULT '🍽️',
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS menu_items (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  price INTEGER NOT NULL,
  available INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0,
  category_id TEXT NOT NULL REFERENCES menu_categories(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL DEFAULT 'false',
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  order_number TEXT NOT NULL UNIQUE,
  idempotency_key TEXT NOT NULL UNIQUE,
  order_type TEXT NOT NULL CHECK(order_type IN ('delivery', 'dine_in', 'take_away')),
  order_date TEXT NOT NULL,
  order_time TEXT NOT NULL,
  customer_name TEXT NOT NULL,
  customer_phone TEXT NOT NULL DEFAULT '',
  table_number TEXT NOT NULL DEFAULT '',
  delivery_address TEXT NOT NULL DEFAULT '',
  delivery_pincode TEXT NOT NULL DEFAULT '',
  total_item_count INTEGER NOT NULL,
  subtotal REAL NOT NULL,
  tax REAL NOT NULL DEFAULT 0,
  delivery_charges REAL NOT NULL DEFAULT 0,
  discount REAL NOT NULL DEFAULT 0,
  grand_total REAL NOT NULL,
  payment_method TEXT NOT NULL DEFAULT 'Cash',
  payment_status TEXT NOT NULL DEFAULT 'Pending',
  order_status TEXT NOT NULL DEFAULT 'New',
  special_instructions TEXT NOT NULL DEFAULT '',
  sheets_tab TEXT NOT NULL,
  sheets_sync_status TEXT NOT NULL DEFAULT 'pending' CHECK(sheets_sync_status IN ('pending', 'synced', 'failed')),
  sheets_sync_attempts INTEGER NOT NULL DEFAULT 0,
  sheets_last_error TEXT NOT NULL DEFAULT '',
  sheets_synced_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS order_items (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  menu_item_id TEXT,
  item_name TEXT NOT NULL,
  quantity INTEGER NOT NULL,
  unit_price REAL NOT NULL,
  subtotal REAL NOT NULL
);

CREATE TABLE IF NOT EXISTS rate_limits (
  key TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  window_start INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_orders_type_status ON orders(order_type, order_status);
CREATE INDEX IF NOT EXISTS idx_orders_date ON orders(order_date);
CREATE INDEX IF NOT EXISTS idx_orders_sync ON orders(sheets_sync_status);
CREATE INDEX IF NOT EXISTS idx_orders_created ON orders(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_order_items_order_id ON order_items(order_id);
CREATE INDEX IF NOT EXISTS idx_menu_items_category ON menu_items(category_id);

-- Default admin user (admin@chillilounge.com / admin123)
INSERT OR IGNORE INTO admin_users (id, email, password_hash)
VALUES ('admin-default-1', 'admin@chillilounge.com', '$2b$06$TBzxsw0SIxzXeiHdsyuXU.OTG56UiheRrgGwZ9g8CdObh6k0TnIze');

-- Default sequential order counters
INSERT OR IGNORE INTO counters (key, value) VALUES ('dine_in', 0);
INSERT OR IGNORE INTO counters (key, value) VALUES ('delivery', 0);
INSERT OR IGNORE INTO counters (key, value) VALUES ('take_away', 0);

-- Default settings (all 3 order types enabled)
INSERT OR IGNORE INTO settings (key, value) VALUES ('dine_in_enabled', 'true');
INSERT OR IGNORE INTO settings (key, value) VALUES ('delivery_enabled', 'true');
INSERT OR IGNORE INTO settings (key, value) VALUES ('takeaway_enabled', 'true');

-- Default menu categories
INSERT OR IGNORE INTO menu_categories (id, name, emoji, sort_order) VALUES
  ('cat-starters', 'Starters', '🍗', 0),
  ('cat-biryani', 'Biryani', '🍚', 1),
  ('cat-rice-noodles', 'Rice & Noodles', '🍜', 2),
  ('cat-seafood', 'Seafood Specials', '🦐', 3),
  ('cat-beverages', 'Beverages', '🥤', 4);

-- Default menu items
INSERT OR IGNORE INTO menu_items (id, name, description, price, available, sort_order, category_id) VALUES
  ('item-1', 'Chicken 65', 'Spicy deep-fried chicken, curry leaf tempering', 280, 1, 0, 'cat-starters'),
  ('item-2', 'Chicken BBQ', 'Charcoal grilled, house marinade', 340, 1, 1, 'cat-starters'),
  ('item-3', 'Prawns Fry', 'Pan tossed with Andhra spices', 380, 1, 2, 'cat-starters'),
  ('item-4', 'Fish Fingers', 'Crumb fried, served with dip', 320, 1, 3, 'cat-starters'),
  ('item-5', 'Chicken Biryani', 'Slow-cooked dum style, raita included', 350, 1, 4, 'cat-biryani'),
  ('item-6', 'Prawns Biryani', 'Coastal style, mild spice', 420, 1, 5, 'cat-biryani'),
  ('item-7', 'Fish Biryani', 'Boneless fillets, fragrant rice', 400, 1, 6, 'cat-biryani'),
  ('item-8', 'Chicken Fried Rice', 'Wok tossed, soy and pepper', 220, 1, 7, 'cat-rice-noodles'),
  ('item-9', 'Veg Fried Rice', 'Mixed vegetables, garlic', 180, 1, 8, 'cat-rice-noodles'),
  ('item-10', 'Chicken Noodles', 'Hakka style, schezwan option', 240, 1, 9, 'cat-rice-noodles'),
  ('item-11', 'Prawns Masala', 'Rich onion tomato gravy', 450, 1, 10, 'cat-seafood'),
  ('item-12', 'Fish Curry', 'Tangy tamarind base', 380, 1, 11, 'cat-seafood'),
  ('item-13', 'Grilled Fish', 'Whole fillet, herb butter', 480, 1, 12, 'cat-seafood'),
  ('item-14', 'Fresh Lime Soda', 'Sweet or salted', 90, 1, 13, 'cat-beverages'),
  ('item-15', 'Mocktail', 'Ask for today''s special flavor', 150, 1, 14, 'cat-beverages'),
  ('item-16', 'Soft Drink', '330ml can', 80, 1, 15, 'cat-beverages');
