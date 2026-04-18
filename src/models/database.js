const Database = require("better-sqlite3");
const path = require("path");

const DB_PATH = path.join(__dirname, "../../data/stamps.db");

let db;

function getDb() {
  if (!db) {
    const fs = require("fs");
    fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

    db = new Database(DB_PATH);
    db.pragma("journal_mode = WAL");
    db.pragma("foreign_keys = ON");
    initSchema();
  }
  return db;
}

function initSchema() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS customers (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      phone TEXT UNIQUE,
      email TEXT UNIQUE,
      current_stamps INTEGER DEFAULT 0,
      total_stamps INTEGER DEFAULT 0,
      rewards_earned INTEGER DEFAULT 0,
      rewards_redeemed INTEGER DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS stamp_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      customer_id TEXT NOT NULL REFERENCES customers(id),
      event_type TEXT NOT NULL CHECK(event_type IN ('stamp', 'redeem')),
      stamps INTEGER DEFAULT 1,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS passes (
      serial_number TEXT PRIMARY KEY,
      customer_id TEXT NOT NULL REFERENCES customers(id),
      auth_token TEXT NOT NULL,
      last_updated TEXT DEFAULT (datetime('now'))
    );
  `);
}

module.exports = { getDb };
