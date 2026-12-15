import type Database from 'better-sqlite3';

/**
 * Bulk category reassignment has no equivalent in the original circulation
 * action list, so widen the CHECK constraint to accept `categorized`. SQLite
 * cannot alter a CHECK constraint in place, hence the table rebuild; nothing
 * references circulation_logs so the drop/rename is safe.
 */
export function up(db: Database.Database): void {
  db.exec(`
    CREATE TABLE circulation_logs_new (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      binder_id INTEGER NOT NULL REFERENCES binders(id) ON DELETE CASCADE,
      action TEXT NOT NULL CHECK(action IN ('indexed', 'pulled_out', 'borrowed', 'returned', 'relocated', 'audited', 'marked_missing', 'categorized')),
      from_location_id INTEGER REFERENCES locations(id) ON DELETE SET NULL,
      to_location_id INTEGER REFERENCES locations(id) ON DELETE SET NULL,
      actor_name TEXT,
      department TEXT,
      due_date TEXT,
      notes TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    INSERT INTO circulation_logs_new (
      id, binder_id, action, from_location_id, to_location_id,
      actor_name, department, due_date, notes, created_at
    )
    SELECT
      id, binder_id, action, from_location_id, to_location_id,
      actor_name, department, due_date, notes, created_at
    FROM circulation_logs;

    DROP TABLE circulation_logs;
    ALTER TABLE circulation_logs_new RENAME TO circulation_logs;
    CREATE INDEX IF NOT EXISTS idx_circulation_binder ON circulation_logs(binder_id);
  `);
}
