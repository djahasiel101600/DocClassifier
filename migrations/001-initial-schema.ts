import type Database from 'better-sqlite3';

export function up(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS locations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      zone TEXT NOT NULL,
      cabinet TEXT NOT NULL,
      shelf TEXT NOT NULL,
      capacity INTEGER NOT NULL DEFAULT 30,
      description TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(zone, cabinet, shelf)
    );

    CREATE TABLE IF NOT EXISTS categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      code_prefix TEXT NOT NULL UNIQUE,
      keywords TEXT NOT NULL DEFAULT '',
      description TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS binders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      binder_code TEXT NOT NULL UNIQUE,
      qr_token TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      unit_code TEXT,
      series_code TEXT,
      date_coverage TEXT,
      volume_info TEXT,
      ocr_raw_text TEXT,
      cover_image_path TEXT,
      category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
      location_id INTEGER REFERENCES locations(id) ON DELETE SET NULL,
      home_location_id INTEGER REFERENCES locations(id) ON DELETE SET NULL,
      status TEXT NOT NULL DEFAULT 'available' CHECK(status IN ('available', 'borrowed', 'relocated', 'missing')),
      current_borrower TEXT,
      borrower_dept TEXT,
      due_date TEXT,
      notes TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS circulation_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      binder_id INTEGER NOT NULL REFERENCES binders(id) ON DELETE CASCADE,
      action TEXT NOT NULL CHECK(action IN ('indexed', 'pulled_out', 'borrowed', 'returned', 'relocated', 'audited', 'marked_missing')),
      from_location_id INTEGER REFERENCES locations(id) ON DELETE SET NULL,
      to_location_id INTEGER REFERENCES locations(id) ON DELETE SET NULL,
      actor_name TEXT,
      department TEXT,
      due_date TEXT,
      notes TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS audits (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      location_id INTEGER REFERENCES locations(id) ON DELETE SET NULL,
      cabinet_filter TEXT,
      auditor_name TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'in_progress' CHECK(status IN ('in_progress', 'completed')),
      expected_count INTEGER NOT NULL DEFAULT 0,
      verified_count INTEGER NOT NULL DEFAULT 0,
      missing_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      completed_at TEXT
    );

    CREATE TABLE IF NOT EXISTS audit_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      audit_id INTEGER NOT NULL REFERENCES audits(id) ON DELETE CASCADE,
      binder_id INTEGER NOT NULL REFERENCES binders(id) ON DELETE CASCADE,
      result TEXT NOT NULL DEFAULT 'pending' CHECK(result IN ('pending', 'verified', 'missing', 'misplaced')),
      scanned_at TEXT,
      notes TEXT,
      UNIQUE(audit_id, binder_id)
    );

    CREATE TABLE IF NOT EXISTS reserved_stickers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      binder_code TEXT NOT NULL UNIQUE,
      qr_token TEXT NOT NULL UNIQUE,
      status TEXT NOT NULL DEFAULT 'reserved' CHECK(status IN ('reserved', 'used')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      used_at TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_binders_status ON binders(status);
    CREATE INDEX IF NOT EXISTS idx_binders_category ON binders(category_id);
    CREATE INDEX IF NOT EXISTS idx_binders_location ON binders(location_id);
    CREATE INDEX IF NOT EXISTS idx_circulation_binder ON circulation_logs(binder_id);
    CREATE INDEX IF NOT EXISTS idx_reserved_stickers_status ON reserved_stickers(status);
  `);
}
