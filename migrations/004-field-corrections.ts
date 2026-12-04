import type Database from 'better-sqlite3';

/**
 * Human corrections, kept as the training signal.
 *
 * There is no model in the runtime any more, so the only way the engine gets
 * better is a clerk disagreeing with it in a structured way. Each row records
 * what the engine said, what the clerk changed it to, and the transcript that
 * produced it; `exported_at` lets the dataset builder append each correction to
 * the corpus exactly once.
 */
export function up(db: Database.Database): void {
  db.exec(`
    CREATE TABLE field_corrections (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      binder_id INTEGER REFERENCES binders(id) ON DELETE SET NULL,
      engine_run_id INTEGER REFERENCES engine_runs(id) ON DELETE SET NULL,
      document_type TEXT NOT NULL DEFAULT 'UNKNOWN',
      field TEXT NOT NULL,
      engine_value TEXT NOT NULL DEFAULT '',
      corrected_value TEXT NOT NULL DEFAULT '',
      raw_text TEXT NOT NULL DEFAULT '',
      operator_name TEXT NOT NULL DEFAULT '',
      exported_at TEXT
    );

    CREATE INDEX idx_field_corrections_pending ON field_corrections(exported_at);
    CREATE INDEX idx_field_corrections_binder ON field_corrections(binder_id);
  `);
}
