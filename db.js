const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');

const DB_FILE = path.join(__dirname, 'data', 'barn.db');
fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });

const db = new Database(DB_FILE);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
db.pragma('busy_timeout = 5000');

db.exec(`
  CREATE TABLE IF NOT EXISTS cabins (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    type TEXT NOT NULL,
    description TEXT NOT NULL,
    capacity INTEGER NOT NULL,
    capacity_comfort INTEGER NOT NULL,
    area INTEGER NOT NULL,
    price_per_night INTEGER NOT NULL,
    image_url TEXT NOT NULL,
    gallery TEXT NOT NULL DEFAULT '[]',
    features TEXT NOT NULL DEFAULT '[]'
  );

  CREATE TABLE IF NOT EXISTS bookings (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    cabin_id INTEGER NOT NULL REFERENCES cabins(id),
    guest_name TEXT NOT NULL,
    guest_phone TEXT NOT NULL,
    guests INTEGER NOT NULL DEFAULT 2,
    check_in_date TEXT NOT NULL,
    check_out_date TEXT NOT NULL,
    nights INTEGER NOT NULL,
    total_price INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'active',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_bookings_cabin_dates
    ON bookings(cabin_id, check_in_date, check_out_date, status);

  CREATE TABLE IF NOT EXISTS services (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT NOT NULL,
    price INTEGER NOT NULL,
    price_unit TEXT NOT NULL,
    image_url TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS service_requests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    service_id INTEGER NOT NULL REFERENCES services(id),
    guest_name TEXT NOT NULL,
    guest_phone TEXT NOT NULL,
    comment TEXT,
    status TEXT NOT NULL DEFAULT 'new',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    created INTEGER NOT NULL,
    last_seen INTEGER NOT NULL,
    ip TEXT,
    ua TEXT
  );
`);

// Миграция: добавить колонку guests, если её ещё нет
try {
  const cols = db.prepare("PRAGMA table_info(bookings)").all().map((c) => c.name);
  if (!cols.includes('guests')) {
    db.exec('ALTER TABLE bookings ADD COLUMN guests INTEGER NOT NULL DEFAULT 2');
  }
} catch (_) {}

// Миграция: галерея и удобства барнов (страница домика)
try {
  const cc = db.prepare("PRAGMA table_info(cabins)").all().map((c) => c.name);
  if (!cc.includes('gallery')) db.exec("ALTER TABLE cabins ADD COLUMN gallery TEXT NOT NULL DEFAULT '[]'");
  if (!cc.includes('features')) db.exec("ALTER TABLE cabins ADD COLUMN features TEXT NOT NULL DEFAULT '[]'");
} catch (_) {}

module.exports = db;
