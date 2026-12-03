-- 0005: checkout. A custodian holds a work for 30 minutes while paying; an order records the sale.
-- Each order item keeps the price, shipping and the split it was sold at, so later edits never
-- change a past sale. Splits are basis points (7000 = 70%), defaults from settings.
CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  number TEXT NOT NULL UNIQUE,                     -- shown to people, e.g. SR-7K2Q9D
  member_id TEXT NOT NULL REFERENCES members(id),
  status TEXT NOT NULL DEFAULT 'pending_payment' CHECK (status IN
    ('pending_payment','paid','shipped','delivered','cancelled','expired','refunded')),
  currency TEXT NOT NULL DEFAULT 'USD',
  subtotal_usd INTEGER NOT NULL,
  shipping_usd INTEGER NOT NULL,
  total_usd INTEGER NOT NULL,
  ship_region TEXT NOT NULL CHECK (ship_region IN ('india','international')),
  ship_name TEXT NOT NULL, ship_line1 TEXT NOT NULL, ship_line2 TEXT,
  ship_city TEXT NOT NULL, ship_region_name TEXT, ship_postcode TEXT,
  ship_country TEXT NOT NULL, ship_phone TEXT,
  payment_provider TEXT,                           -- test | stripe | razorpay | manual
  payment_ref TEXT,
  test_mode INTEGER NOT NULL DEFAULT 0,             -- 1 = no real money (private stage)
  tracking TEXT, admin_note TEXT,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
  paid_at TEXT, shipped_at TEXT, delivered_at TEXT, cancelled_at TEXT
);
CREATE INDEX IF NOT EXISTS orders_member ON orders(member_id, created_at);
CREATE INDEX IF NOT EXISTS orders_status ON orders(status);

CREATE TABLE IF NOT EXISTS order_items (
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  work_id TEXT NOT NULL REFERENCES works(id),
  artist_id TEXT NOT NULL REFERENCES artists(id),
  title TEXT NOT NULL,
  price_usd INTEGER NOT NULL,
  shipping_usd INTEGER NOT NULL,
  artist_bps INTEGER NOT NULL,                      -- artist's share at the time of sale
  residency_bps INTEGER NOT NULL,                   -- residency fund's share
  artist_payout_usd INTEGER NOT NULL,
  residency_usd INTEGER NOT NULL,
  PRIMARY KEY (order_id, work_id)
);
CREATE INDEX IF NOT EXISTS order_items_work ON order_items(work_id);

CREATE TABLE IF NOT EXISTS holds (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  work_id TEXT NOT NULL REFERENCES works(id),
  member_id TEXT NOT NULL REFERENCES members(id),
  order_id TEXT REFERENCES orders(id),
  created_at TEXT NOT NULL, expires_at TEXT NOT NULL,
  released_at TEXT,
  release_reason TEXT                               -- paid | cancelled | expired | admin
);
CREATE INDEX IF NOT EXISTS holds_open ON holds(released_at, expires_at);
CREATE UNIQUE INDEX IF NOT EXISTS holds_one_open ON holds(work_id) WHERE released_at IS NULL;

CREATE TABLE IF NOT EXISTS payments (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id),
  provider TEXT NOT NULL,
  provider_ref TEXT,
  amount_usd INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('created','succeeded','failed','refunded')),
  test_mode INTEGER NOT NULL DEFAULT 0,
  detail TEXT,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS payments_order ON payments(order_id);
CREATE UNIQUE INDEX IF NOT EXISTS payments_ref ON payments(provider, provider_ref) WHERE provider_ref IS NOT NULL;

-- Sale split (Raheel, 2026-11-27/28): 70% artist; at least 2.5% to the residency fund.
INSERT OR IGNORE INTO settings (key, value, updated_at, updated_by) VALUES
  ('artist_share_bps', '7000', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), 'migration'),
  ('residency_bps', '250', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), 'migration');
