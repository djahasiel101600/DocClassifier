import type Database from 'better-sqlite3';

const BUILT_IN_SCHEMAS = [
  ['REPORT_CHECK_ISSUED', 'Report of Checks Issued'],
  ['REPORT_LIQUIDATION', 'Report of Liquidation'],
  ['REPORT_ADA', 'Report of Advice to Debit Account Issued'],
  ['EQUIPMENT_MONTHLY', 'Equipment Monthly Report'],
  ['FUEL_TRIP_TICKET', "Report of Fuel Consumption and Driver's Trip Tickets"],
  ['CONSTRUCTION_PROJECT', 'Construction Project File'],
] as const;

export function up(db: Database.Database): void {
  db.exec(`
    ALTER TABLE binders ADD COLUMN document_type TEXT;
    ALTER TABLE binders ADD COLUMN schema_version INTEGER;
    ALTER TABLE binders ADD COLUMN metadata_json TEXT NOT NULL DEFAULT '{}';

    CREATE TABLE ocr_document_schemas (
      document_type TEXT NOT NULL,
      schema_version INTEGER NOT NULL CHECK(schema_version > 0),
      display_name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      detection_keywords_json TEXT NOT NULL DEFAULT '[]',
      fields_json TEXT NOT NULL DEFAULT '[]',
      is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN (0, 1)),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (document_type, schema_version)
    );

    CREATE UNIQUE INDEX idx_ocr_document_schemas_active
      ON ocr_document_schemas(document_type)
      WHERE is_active = 1;
    CREATE INDEX idx_binders_document_schema
      ON binders(document_type, schema_version);
  `);

  const insertSchema = db.prepare(`
    INSERT INTO ocr_document_schemas (
      document_type, schema_version, display_name
    ) VALUES (?, 1, ?)
  `);
  for (const [documentType, displayName] of BUILT_IN_SCHEMAS) {
    insertSchema.run(documentType, displayName);
  }
}
