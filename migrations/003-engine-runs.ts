import type Database from 'better-sqlite3';

/**
 * One row per engine read.
 *
 * The payload the scanner receives carries a capped `lines` list so the queue
 * stays responsive, so the complete recognition result lives here instead. It
 * is both the retraining corpus and the only record of what the engine
 * actually saw when a clerk disputes a field.
 */
export function up(db: Database.Database): void {
  db.exec(`
    CREATE TABLE engine_runs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      binder_id INTEGER REFERENCES binders(id) ON DELETE SET NULL,
      document_type TEXT NOT NULL DEFAULT 'UNKNOWN',
      type_confidence REAL NOT NULL DEFAULT 0,
      confidence TEXT NOT NULL DEFAULT 'low' CHECK(confidence IN ('high', 'medium', 'low')),
      page_rotation REAL NOT NULL DEFAULT 0,
      engine_name TEXT NOT NULL DEFAULT '',
      engine_version TEXT NOT NULL DEFAULT '',
      engine_device TEXT NOT NULL DEFAULT '',
      engine_ms INTEGER NOT NULL DEFAULT 0,
      image_width INTEGER NOT NULL DEFAULT 0,
      image_height INTEGER NOT NULL DEFAULT 0,
      line_count INTEGER NOT NULL DEFAULT 0,
      review_reasons_json TEXT NOT NULL DEFAULT '[]',
      field_evidence_json TEXT NOT NULL DEFAULT '{}',
      lines_json TEXT NOT NULL DEFAULT '[]',
      raw_text TEXT NOT NULL DEFAULT ''
    );

    CREATE INDEX idx_engine_runs_created_at ON engine_runs(created_at);
    CREATE INDEX idx_engine_runs_binder ON engine_runs(binder_id);
    CREATE INDEX idx_engine_runs_type ON engine_runs(document_type);
  `);
}
