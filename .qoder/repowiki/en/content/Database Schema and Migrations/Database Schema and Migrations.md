# Database Schema and Migrations

<cite>
**Referenced Files in This Document**
- [migrations/001-initial-schema.ts](file://migrations/001-initial-schema.ts)
- [migrations/002-ocr-document-schemas.ts](file://migrations/002-ocr-document-schemas.ts)
- [migrations/003-engine-runs.ts](file://migrations/003-engine-runs.ts)
- [migrations/004-field-corrections.ts](file://migrations/004-field-corrections.ts)
- [server.ts](file://server.ts)
- [migrate.ts](file://migrate.ts)
- [src/types.ts](file://src/types.ts)
</cite>

## Table of Contents
1. [Introduction](#introduction)
2. [Project Structure](#project-structure)
3. [Core Components](#core-components)
4. [Architecture Overview](#architecture-overview)
5. [Detailed Component Analysis](#detailed-component-analysis)
6. [Dependency Analysis](#dependency-analysis)
7. [Performance Considerations](#performance-considerations)
8. [Troubleshooting Guide](#troubleshooting-guide)
9. [Conclusion](#conclusion)
10. [Appendices](#appendices)

## Introduction
This document describes the SQLite data model used by the application, including entity relationships, keys, indexes, constraints, and validation rules. It also documents the migration system for schema evolution, versioning of OCR document schemas, and operational considerations such as performance, lifecycle policies, retention, and backup strategies.

## Project Structure
The database schema is defined through TypeScript migration files executed at runtime or via a standalone migration script. The server initializes the database, enables WAL mode and foreign keys, creates a migrations tracking table, and applies pending migrations.

```mermaid
graph TB
A["server.ts"] --> B["migrations/001-initial-schema.ts"]
A --> C["migrations/002-ocr-document-schemas.ts"]
A --> D["migrations/003-engine-runs.ts"]
A --> E["migrations/004-field-corrections.ts"]
F["migrate.ts"] --> B
F --> C
G["src/types.ts"] -. "runtime types" .-> A
```

**Diagram sources**
- [server.ts:74-113](file://server.ts#L74-L113)
- [migrations/001-initial-schema.ts:1-101](file://migrations/001-initial-schema.ts#L1-L101)
- [migrations/002-ocr-document-schemas.ts:1-46](file://migrations/002-ocr-document-schemas.ts#L1-L46)
- [migrations/003-engine-runs.ts:1-39](file://migrations/003-engine-runs.ts#L1-L39)
- [migrations/004-field-corrections.ts:1-32](file://migrations/004-field-corrections.ts#L1-L32)
- [migrate.ts:1-45](file://migrate.ts#L1-L45)
- [src/types.ts:1-281](file://src/types.ts#L1-L281)

**Section sources**
- [server.ts:74-113](file://server.ts#L74-L113)
- [migrate.ts:1-45](file://migrate.ts#L1-L45)

## Core Components
The schema centers on these entities:
- Locations: physical storage locations with zone, cabinet, shelf, capacity, and description.
- Categories: classification metadata with name, code prefix, keywords, and description.
- Binders: core records representing physical binders, linked to category and location(s), with status and circulation fields.
- Circulation logs: immutable audit trail of binder movements and actions.
- Audits and audit items: inventory audits scoped to locations and their item-level results.
- Reserved stickers: pre-reserved QR tokens and binder codes.
- OCR document schemas: versioned field definitions per document type.
- Engine runs: recognition results and evidence for each engine read.
- Field corrections: human corrections that feed retraining.

Key relationships:
- Binders reference categories and two locations (current and home).
- Circulation logs reference binders and optional from/to locations.
- Audit items reference audits and binders.
- Engine runs and field corrections reference binders; field corrections also reference engine runs.

Indexes:
- Status, category, and location lookups on binders.
- Binder ID index on circulation logs.
- Active schema uniqueness per document type.
- Binder and type indexes on engine runs.
- Pending export index on field corrections.

Constraints and validation:
- CHECK constraints enforce allowed values for status, action, confidence, schema_version, and active flags.
- Foreign keys are enforced at runtime.
- Application-level validation enforces JSON structure, lengths, reserved keys, and select options for OCR metadata.

**Section sources**
- [migrations/001-initial-schema.ts:5-99](file://migrations/001-initial-schema.ts#L5-L99)
- [migrations/002-ocr-document-schemas.ts:12-45](file://migrations/002-ocr-document-schemas.ts#L12-L45)
- [migrations/003-engine-runs.ts:11-38](file://migrations/003-engine-runs.ts#L11-L38)
- [migrations/004-field-corrections.ts:12-31](file://migrations/004-field-corrections.ts#L12-L31)
- [server.ts:74-113](file://server.ts#L74-L113)
- [server.ts:333-435](file://server.ts#L333-L435)
- [server.ts:453-508](file://server.ts#L453-L508)
- [src/types.ts:1-281](file://src/types.ts#L1-L281)

## Architecture Overview
The runtime database configuration and migration flow ensure consistent schema state across deployments.

```mermaid
sequenceDiagram
participant App as "Application"
participant DB as "SQLite (WAL)"
participant Mig as "Migration Runner"
App->>DB : Open DB path<br/>Enable WAL + foreign_keys
App->>Mig : Create schema_migrations if missing
loop For each migration
Mig->>DB : SELECT applied?
alt Not applied
Mig->>DB : BEGIN TRANSACTION
Mig->>DB : Execute migration up()
Mig->>DB : INSERT schema_migrations(id)
Mig->>DB : COMMIT
else Applied
Mig->>DB : Skip
end
end
```

**Diagram sources**
- [server.ts:74-113](file://server.ts#L74-L113)
- [migrate.ts:16-43](file://migrate.ts#L16-L43)

## Detailed Component Analysis

### Locations
- Purpose: Physical storage units.
- Primary key: id (autoincrement integer).
- Unique constraint: composite unique on (zone, cabinet, shelf).
- Columns: zone, cabinet, shelf, capacity (default 30), description, created_at.
- Notes: Used by binders (current and home) and audits.

**Section sources**
- [migrations/001-initial-schema.ts:5-14](file://migrations/001-initial-schema.ts#L5-L14)

### Categories
- Purpose: Classification taxonomy.
- Primary key: id (autoincrement integer).
- Unique constraint: code_prefix is unique.
- Columns: name, code_prefix, keywords (default empty string), description, created_at.

**Section sources**
- [migrations/001-initial-schema.ts:16-23](file://migrations/001-initial-schema.ts#L16-L23)

### Binders
- Purpose: Central record for a physical binder.
- Primary key: id (autoincrement integer).
- Unique constraints: binder_code, qr_token.
- Foreign keys:
  - category_id -> categories.id (ON DELETE SET NULL).
  - location_id -> locations.id (ON DELETE SET NULL).
  - home_location_id -> locations.id (ON DELETE SET NULL).
- CHECK constraint: status IN ('available','borrowed','relocated','missing').
- Columns include identifiers, descriptive fields, OCR raw text, cover image path, category and location references, borrower info, due date, notes, timestamps.
- Added by later migration: document_type, schema_version, metadata_json (default '{}').

Indexes:
- idx_binders_status
- idx_binders_category
- idx_binders_location
- idx_binders_document_schema (document_type, schema_version)

Validation rules:
- Metadata must match an active schema version for the document type.
- Required fields, value types, and select options are validated at write time.
- Reserved keys are disallowed.

**Section sources**
- [migrations/001-initial-schema.ts:25-46](file://migrations/001-initial-schema.ts#L25-L46)
- [migrations/001-initial-schema.ts:94-98](file://migrations/001-initial-schema.ts#L94-L98)
- [migrations/002-ocr-document-schemas.ts:12-35](file://migrations/002-ocr-document-schemas.ts#L12-L35)
- [server.ts:453-508](file://server.ts#L453-L508)

### Circulation Logs
- Purpose: Immutable history of binder actions.
- Primary key: id (autoincrement integer).
- Foreign keys:
  - binder_id -> binders.id (ON DELETE CASCADE).
  - from_location_id -> locations.id (ON DELETE SET NULL).
  - to_location_id -> locations.id (ON DELETE SET NULL).
- CHECK constraint: action IN ('indexed','pulled_out','borrowed','returned','relocated','audited','marked_missing').
- Columns include actor, department, due date, notes, created_at.

Index:
- idx_circulation_binder on binder_id.

**Section sources**
- [migrations/001-initial-schema.ts:48-59](file://migrations/001-initial-schema.ts#L48-L59)
- [migrations/001-initial-schema.ts:97-98](file://migrations/001-initial-schema.ts#L97-L98)

### Audits and Audit Items
- Audits:
  - Primary key: id.
  - Foreign key: location_id -> locations.id (ON DELETE SET NULL).
  - CHECK constraint: status IN ('in_progress','completed').
  - Columns: title, cabinet_filter, auditor_name, counts, timestamps.
- Audit items:
  - Primary key: id.
  - Foreign keys: audit_id -> audits.id (ON DELETE CASCADE), binder_id -> binders.id (ON DELETE CASCADE).
  - CHECK constraint: result IN ('pending','verified','missing','misplaced').
  - Unique constraint: (audit_id, binder_id).

**Section sources**
- [migrations/001-initial-schema.ts:61-83](file://migrations/001-initial-schema.ts#L61-L83)

### Reserved Stickers
- Purpose: Pre-reserved binder codes and QR tokens.
- Primary key: id.
- Unique constraints: binder_code, qr_token.
- CHECK constraint: status IN ('reserved','used').
- Columns: created_at, used_at.

Index:
- idx_reserved_stickers_status.

**Section sources**
- [migrations/001-initial-schema.ts:85-92](file://migrations/001-initial-schema.ts#L85-L92)
- [migrations/001-initial-schema.ts:98](file://migrations/001-initial-schema.ts#L98)

### OCR Document Schemas
- Purpose: Versioned field definitions for document types.
- Primary key: (document_type, schema_version).
- CHECK constraints:
  - schema_version > 0.
  - is_active IN (0,1).
- Columns: display_name, description, detection_keywords_json (default '[]'), fields_json (default '[]'), created_at.
- Indexes:
  - Unique partial index on (document_type) WHERE is_active = 1.
  - idx_binders_document_schema on binders(document_type, schema_version).

Built-in schemas are seeded during migration.

**Section sources**
- [migrations/002-ocr-document-schemas.ts:12-45](file://migrations/002-ocr-document-schemas.ts#L12-L45)

### Engine Runs
- Purpose: Store full OCR recognition output and evidence per engine read.
- Primary key: id.
- Foreign key: binder_id -> binders.id (ON DELETE SET NULL).
- CHECK constraint: confidence IN ('high','medium','low').
- Columns: created_at, document_type, type_confidence, page_rotation, engine details, image dimensions, line_count, review_reasons_json, field_evidence_json, lines_json, raw_text.

Indexes:
- idx_engine_runs_created_at
- idx_engine_runs_binder
- idx_engine_runs_type

**Section sources**
- [migrations/003-engine-runs.ts:11-38](file://migrations/003-engine-runs.ts#L11-L38)

### Field Corrections
- Purpose: Human corrections used as training signal.
- Primary key: id.
- Foreign keys:
  - binder_id -> binders.id (ON DELETE SET NULL).
  - engine_run_id -> engine_runs.id (ON DELETE SET NULL).
- Columns: created_at, document_type, field, engine_value, corrected_value, raw_text, operator_name, exported_at.

Indexes:
- idx_field_corrections_pending on exported_at.
- idx_field_corrections_binder on binder_id.

**Section sources**
- [migrations/004-field-corrections.ts:12-31](file://migrations/004-field-corrections.ts#L12-L31)

### Data Model Relationships Diagram
```mermaid
erDiagram
LOCATIONS {
int id PK
text zone
text cabinet
text shelf
int capacity
text description
text created_at
}
CATEGORIES {
int id PK
text name
text code_prefix UK
text keywords
text description
text created_at
}
BINDERS {
int id PK
text binder_code UK
text qr_token UK
text title
text unit_code
text series_code
text date_coverage
text volume_info
text ocr_raw_text
text cover_image_path
int category_id FK
int location_id FK
int home_location_id FK
text status
text current_borrower
text borrower_dept
text due_date
text notes
text created_at
text updated_at
text document_type
int schema_version
text metadata_json
}
CIRCULATION_LOGS {
int id PK
int binder_id FK
text action
int from_location_id FK
int to_location_id FK
text actor_name
text department
text due_date
text notes
text created_at
}
AUDITS {
int id PK
text title
int location_id FK
text cabinet_filter
text auditor_name
text status
int expected_count
int verified_count
int missing_count
text created_at
text completed_at
}
AUDIT_ITEMS {
int id PK
int audit_id FK
int binder_id FK
text result
text scanned_at
text notes
}
RESERVED_STICKERS {
int id PK
text binder_code UK
text qr_token UK
text status
text created_at
text used_at
}
OCR_DOCUMENT_SCHEMAS {
text document_type PK
int schema_version PK
text display_name
text description
text detection_keywords_json
text fields_json
int is_active
text created_at
}
ENGINE_RUNS {
int id PK
text created_at
int binder_id FK
text document_type
real type_confidence
text confidence
real page_rotation
text engine_name
text engine_version
text engine_device
int engine_ms
int image_width
int image_height
int line_count
text review_reasons_json
text field_evidence_json
text lines_json
text raw_text
}
FIELD_CORRECTIONS {
int id PK
text created_at
int binder_id FK
int engine_run_id FK
text document_type
text field
text engine_value
text corrected_value
text raw_text
text operator_name
text exported_at
}
LOCATIONS ||--o{ BINDERS : "current/home"
CATEGORIES ||--o{ BINDERS : "category"
LOCATIONS ||--o{ CIRCULATION_LOGS : "from/to"
BINDERS ||--o{ CIRCULATION_LOGS : "action"
LOCATIONS ||--o{ AUDITS : "scope"
AUDITS ||--o{ AUDIT_ITEMS : "items"
BINDERS ||--o{ AUDIT_ITEMS : "item"
BINDERS ||--o{ ENGINE_RUNS : "read"
ENGINE_RUNS ||--o{ FIELD_CORRECTIONS : "correction"
BINDERS ||--o{ FIELD_CORRECTIONS : "correction"
OCR_DOCUMENT_SCHEMAS ||--o{ BINDERS : "metadata schema"
```

**Diagram sources**
- [migrations/001-initial-schema.ts:5-99](file://migrations/001-initial-schema.ts#L5-L99)
- [migrations/002-ocr-document-schemas.ts:12-45](file://migrations/002-ocr-document-schemas.ts#L12-L45)
- [migrations/003-engine-runs.ts:11-38](file://migrations/003-engine-runs.ts#L11-L38)
- [migrations/004-field-corrections.ts:12-31](file://migrations/004-field-corrections.ts#L12-L31)

## Dependency Analysis
- Runtime initialization:
  - WAL journal mode and foreign keys enabled.
  - schema_migrations table created and checked before applying migrations.
- Migration ordering:
  - Initial schema first, then OCR schemas, then engine runs, then field corrections.
- OCR schema versioning:
  - Active schema selected by (document_type, is_active=1).
  - Updates create a new version and deactivate the previous one atomically.
- Validation dependencies:
  - Binder metadata writes depend on existence of matching schema version and field definitions.
  - OCR schema creation/update validates field keys, types, required flags, and options.

```mermaid
flowchart TD
Start(["Server start"]) --> Init["Open DB<br/>Enable WAL + FK"]
Init --> CheckMig["Create schema_migrations"]
CheckMig --> Apply["Apply pending migrations"]
Apply --> Ready(["Schema ready"])
```

**Diagram sources**
- [server.ts:74-113](file://server.ts#L74-L113)
- [migrate.ts:16-43](file://migrate.ts#L16-L43)

**Section sources**
- [server.ts:74-113](file://server.ts#L74-L113)
- [migrate.ts:1-45](file://migrate.ts#L1-L45)

## Performance Considerations
- Journaling: WAL mode improves concurrent reads and reduces locking overhead.
- Foreign keys: Enforced at runtime for referential integrity.
- Indexes:
  - Frequent filters on binders.status, binders.category_id, binders.location_id.
  - Circulation log queries filtered by binder_id.
  - Engine runs indexed by created_at, binder_id, and document_type for analytics and retrieval.
  - Field corrections indexed by exported_at to support batch export.
- JSON columns:
  - metadata_json, detection_keywords_json, fields_json, review_reasons_json, field_evidence_json, lines_json store structured data without additional tables.
  - Application parses and validates JSON safely; invalid content falls back to defaults.
- Query patterns:
  - Binder selection joins categories and locations, plus active OCR schema fields.
  - Active schema lookup uses a partial unique index for fast filtering.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- Migration conflicts:
  - Ensure schema_migrations entries exist before running migrations.
  - If a migration fails mid-transaction, rollback occurs automatically.
- Foreign key violations:
  - Deleting a referenced binder will cascade or set null according to constraints.
  - Verify ON DELETE behavior when removing locations or categories.
- OCR schema validation errors:
  - Ensure document_type matches uppercase identifier rules.
  - Provide valid fields array with unique keys and supported types.
  - Built-in document types cannot override detection keywords.
- Metadata validation failures:
  - All required fields must be present and non-empty.
  - Select fields must use configured options; boolean fields must be Yes/No; numeric fields must parse.
- Engine integration timeouts:
  - Adjust ENGINE_REQUEST_TIMEOUT_MS within allowed bounds.
  - Confirm engine URL and connectivity.

**Section sources**
- [server.ts:74-113](file://server.ts#L74-L113)
- [server.ts:333-435](file://server.ts#L333-L435)
- [server.ts:453-508](file://server.ts#L453-L508)
- [server.ts:17-32](file://server.ts#L17-L32)

## Conclusion
The schema provides a robust foundation for binder management, location tracking, circulation auditing, and OCR-driven metadata extraction. Migrations ensure safe evolution, while indexes and constraints maintain performance and integrity. Operational controls around OCR training and metadata validation protect data quality.

[No sources needed since this section summarizes without analyzing specific files]

## Appendices

### Migration System and Rollback Procedures
- Tracking:
  - schema_migrations stores applied migration IDs and timestamps.
- Application:
  - Server checks each migration ID and executes its up() function inside a transaction before recording it.
  - Standalone migrate.ts supports initial migrations for environments where the server does not run.
- Rollback:
  - No down() functions are implemented. To roll back, manually revert changes and remove corresponding rows from schema_migrations, then reapply migrations in order.
  - Prefer creating additive migrations rather than destructive changes.

**Section sources**
- [server.ts:74-113](file://server.ts#L74-L113)
- [migrate.ts:16-43](file://migrate.ts#L16-L43)

### Data Lifecycle Policies, Retention, and Backup Strategies
- Lifecycle:
  - Circulation logs and engine runs accumulate over time; consider periodic archival or partitioning by date ranges.
  - Field corrections marked exported_at can be archived after successful training runs.
- Retention:
  - Implement scheduled jobs to archive or purge old engine runs and corrections based on business policy.
  - Keep audit items and logs for compliance; retain binder records per organizational policy.
- Backup:
  - Use SQLite’s WAL file alongside the main database file for consistent backups.
  - Stop writes or use a consistent snapshot tool before copying files.
  - Schedule regular backups and verify restore procedures.

[No sources needed since this section provides general guidance]