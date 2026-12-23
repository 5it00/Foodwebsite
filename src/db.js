const fs = require('node:fs');
const { DatabaseSync } = require('node:sqlite');
const { DATA_DIR, DB_PATH } = require('./config');

fs.mkdirSync(DATA_DIR, { recursive: true });
const db = new DatabaseSync(DB_PATH);

// Times are stored as milliseconds since 1970, and money in cents.
db.exec(`
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  phone TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'customer' CHECK (role IN ('customer', 'admin')),
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS login_attempts (
  email TEXT PRIMARY KEY COLLATE NOCASE,
  fails INTEGER NOT NULL,
  locked_until INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS password_resets (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS addresses (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  city TEXT NOT NULL, area TEXT NOT NULL, street TEXT NOT NULL, building TEXT NOT NULL, notes TEXT NOT NULL DEFAULT '',
  is_default INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS sections (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  position INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS dishes (
  id INTEGER PRIMARY KEY,
  section_id INTEGER NOT NULL REFERENCES sections(id) ON DELETE RESTRICT,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  price INTEGER NOT NULL CHECK (price > 0), -- the lowest size price when there are sizes
  vegetarian INTEGER NOT NULL DEFAULT 0,
  spicy INTEGER NOT NULL DEFAULT 0,
  allergens TEXT NOT NULL DEFAULT '',
  drawing TEXT NOT NULL DEFAULT '', -- sample dishes only
  photo TEXT NOT NULL DEFAULT '',
  sold_out INTEGER NOT NULL DEFAULT 0,
  hidden INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
-- A size has the full price. An extra is added to it.
CREATE TABLE IF NOT EXISTS choices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  dish_id INTEGER NOT NULL REFERENCES dishes(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('size', 'extra')),
  name TEXT NOT NULL,
  price INTEGER NOT NULL CHECK (price >= 0)
);
CREATE INDEX IF NOT EXISTS choices_by_dish ON choices (dish_id);

CREATE TABLE IF NOT EXISTS cart_items (
  id INTEGER PRIMARY KEY,
  owner TEXT NOT NULL,
  dish_id INTEGER NOT NULL REFERENCES dishes(id) ON DELETE CASCADE,
  size_id INTEGER NOT NULL DEFAULT 0, -- 0 when the dish has no sizes
  extras TEXT NOT NULL DEFAULT '', -- choice ids in order, like 4,7
  note TEXT NOT NULL DEFAULT '',
  qty INTEGER NOT NULL CHECK (qty > 0),
  price_seen INTEGER NOT NULL,
  added_at INTEGER NOT NULL,
  UNIQUE (owner, dish_id, size_id, extras, note)
);

CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  checkout_key TEXT NOT NULL,
  name TEXT NOT NULL, phone TEXT NOT NULL, address TEXT NOT NULL,
  payment TEXT NOT NULL DEFAULT 'cash',
  delivery_fee INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'New' CHECK (status IN ('New', 'Preparing', 'On the way', 'Delivered', 'Cancelled')),
  cancel_reason TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  UNIQUE (user_id, checkout_key)
);
CREATE INDEX IF NOT EXISTS orders_by_status ON orders (status);
-- Names and prices are copied, so changing the menu never changes an old order.
CREATE TABLE IF NOT EXISTS order_items (
  id INTEGER PRIMARY KEY,
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  dish_id INTEGER REFERENCES dishes(id) ON DELETE SET NULL,
  name TEXT NOT NULL, size TEXT NOT NULL, extras TEXT NOT NULL, note TEXT NOT NULL, image TEXT NOT NULL,
  price INTEGER NOT NULL, qty INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS items_by_order ON order_items (order_id);
CREATE TABLE IF NOT EXISTS order_events (
  id INTEGER PRIMARY KEY,
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  status TEXT NOT NULL, user_id INTEGER REFERENCES users(id), at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS events_by_order ON order_events (order_id);

-- One review for each customer and dish.
CREATE TABLE IF NOT EXISTS reviews (
  id INTEGER PRIMARY KEY,
  dish_id INTEGER NOT NULL REFERENCES dishes(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  body TEXT NOT NULL DEFAULT '',
  hidden INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  UNIQUE (dish_id, user_id)
);
`);

db.exec(`
CREATE TABLE IF NOT EXISTS discounts (
  id INTEGER PRIMARY KEY,
  code TEXT NOT NULL UNIQUE COLLATE NOCASE,
  kind TEXT NOT NULL CHECK (kind IN ('percent', 'amount')),
  value INTEGER NOT NULL CHECK (value > 0),
  starts TEXT NOT NULL DEFAULT '', ends TEXT NOT NULL DEFAULT '', -- days like 2026-12-31, both included
  minimum INTEGER NOT NULL DEFAULT 0, max_uses INTEGER NOT NULL DEFAULT 0, -- 0 means no limit
  once_each INTEGER NOT NULL DEFAULT 0,
  stopped INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS cart_codes (owner TEXT PRIMARY KEY, discount_id INTEGER NOT NULL REFERENCES discounts(id) ON DELETE CASCADE);
-- The restaurant's own Arabic words for its menu and details
CREATE TABLE IF NOT EXISTS words (en TEXT PRIMARY KEY COLLATE NOCASE, ar TEXT NOT NULL);
`);

db.exec(`
-- Online payments. order_data is the order as the customer saw it; the order itself is made when the money is paid.
CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  checkout_key TEXT NOT NULL, cart_id TEXT NOT NULL UNIQUE,
  method TEXT NOT NULL CHECK (method IN ('card', 'wallet')),
  amount INTEGER NOT NULL CHECK (amount > 0),
  status TEXT NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'paid', 'failed', 'problem')),
  page TEXT NOT NULL DEFAULT '', ref TEXT NOT NULL DEFAULT '', message TEXT NOT NULL DEFAULT '',
  order_data TEXT NOT NULL, order_id INTEGER UNIQUE REFERENCES orders(id),
  created_at INTEGER NOT NULL, checked_at INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS refunds (
  id INTEGER PRIMARY KEY,
  payment_id INTEGER NOT NULL REFERENCES payments(id), order_id INTEGER NOT NULL REFERENCES orders(id),
  cart_id TEXT NOT NULL UNIQUE, amount INTEGER NOT NULL CHECK (amount > 0),
  status TEXT NOT NULL DEFAULT 'sending' CHECK (status IN ('sending', 'done', 'failed')),
  reason TEXT NOT NULL DEFAULT '', message TEXT NOT NULL DEFAULT '',
  user_id INTEGER REFERENCES users(id), created_at INTEGER NOT NULL, sent_at INTEGER
);
CREATE INDEX IF NOT EXISTS refunds_by_order ON refunds (order_id);
`);

// Columns added after the first version. Existing orders keep working.
const addColumn = (table, name, type) => {
  if (!db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${type}`);
};
addColumn('orders', 'discount', 'INTEGER NOT NULL DEFAULT 0');
addColumn('orders', 'discount_code', "TEXT NOT NULL DEFAULT ''");
addColumn('orders', 'discount_id', 'INTEGER');
addColumn('orders', 'lang', "TEXT NOT NULL DEFAULT 'en'"); // emails about the order use this language

function tx(fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

module.exports = { db, tx };
