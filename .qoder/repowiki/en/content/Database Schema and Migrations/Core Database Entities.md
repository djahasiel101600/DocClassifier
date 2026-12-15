# Core Database Entities

<cite>
**Referenced Files in This Document**
- [001-initial-schema.ts](file://migrations/001-initial-schema.ts)
- [002-ocr-document-schemas.ts](file://migrations/002-ocr-document-schemas.ts)
- [003-engine-runs.ts](file://migrations/003-engine-runs.ts)
- [004-field-corrections.ts](file://migrations/004-field-corrections.ts)
- [server.ts](file://server.ts)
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

## Introduction
This document describes the core database entities for the binder registry system: binders, locations, categories, circulation logs, audits and audit items, reserved stickers, OCR document schemas, engine runs, and field corrections. It explains entity relationships, field definitions, data types, constraints, validation rules, primary and foreign key relationships, indexes, referential integrity, business rules enforced by database constraints, sample data examples, and common query patterns.

The schema is implemented as SQLite migrations executed at application startup. Business rules such as status enums, unique constraints, and cascading operations are enforced directly in the database layer.

## Project Structure
The relational model lives in migration files under `migrations`. The server code references these tables through SQL queries and helper functions.

```mermaid
graph TB
subgraph "Migrations"
M1["001-initial-schema.ts"]
M2["002-ocr-document-schemas.ts"]
M3["003-engine-runs.ts"]
M4["004-field-corrections.ts"]
end
subgraph "Runtime Server"
S["server.ts"]
end
M1 --> S
M2 --> S
M3 --> S
M4 --> S
```

**Diagram sources**
- [001-initial-schema.ts:1-101](file://migrations/001-initial-schema.ts#L1-L101)
- [002-ocr-document-schemas.ts:1-46](file://migrations/002-ocr-document-schemas.ts#L1-L46)
- [003-engine-runs.ts:1-39](file://migrations/003-engine-runs.ts#L1-L39)
- [004-field-corrections.ts:1-32](file://migrations/004-field-corrections.ts#L1-L32)
- [server.ts:244-262](file://server.ts#L244-L262)

**Section sources**
- [001-initial-schema.ts:1-101](file://migrations/001-initial-schema.ts#L1-L101)
- [002-ocr-document-schemas.ts:1-46](file://migrations/002-ocr-document-schemas.ts#L1-L46)
- [003-engine-runs.ts:1-39](file://migrations/003-engine-runs.ts#L1-L39)
- [004-field-corrections.ts:1-32](file://migrations/004-field-corrections.ts#L1-L32)
- [server.ts:244-262](file://server.ts#L244-L262)

## Core Components
The core entities are:
- Locations: physical storage positions with zone, cabinet, shelf, capacity, and description.
- Categories: filing categories with a unique code prefix and optional keywords.
- Binders: the central record for each physical binder, including OCR metadata, category, location, and lifecycle state.
- Circulation Logs: immutable history of binder movements and actions.
- Audits and Audit Items: audit batches and per-binder results.
- Reserved Stickers: pre-reserved sticker codes and QR tokens used to create binders.
- OCR Document Schemas: versioned document-type definitions used by the recognition pipeline.
- Engine Runs: complete engine output for each cover read.
- Field Corrections: human corrections that feed retraining.

Key design characteristics:
- Status values are constrained by CHECK constraints.
- Unique constraints prevent duplicate codes and tokens.
- Foreign keys define referential integrity with ON DELETE behavior.
- Indexes optimize frequent lookups and joins.

**Section sources**
- [001-initial-schema.ts:5-99](file://migrations/001-initial-schema.ts#L5-L99)
- [002-ocr-document-schemas.ts:12-45](file://migrations/002-ocr-document-schemas.ts#L12-L45)
- [003-engine-runs.ts:11-38](file://migrations/003-engine-runs.ts#L11-L38)
- [004-field-corrections.ts:12-31](file://migrations/004-field-corrections.ts#L12-L31)

## Architecture Overview
The following diagram shows how the core entities relate to one another and where validation and indexing occur.

```mermaid
erDiagram
LOCATIONS {
integer id PK
text zone
text cabinet
text shelf
integer capacity
text description
text created_at
}
CATEGORIES {
integer id PK
text name
text code_prefix UK
text keywords
text description
text created_at
}
BINDERS {
integer id PK
text binder_code UK
text qr_token UK
text title
text unit_code
text series_code
text date_coverage
text volume_info
text ocr_raw_text
text cover_image_path
integer category_id FK
integer location_id FK
integer home_location_id FK
text status
text current_borrower
text borrower_dept
text due_date
text notes
text created_at
text updated_at
text document_type
integer schema_version
text metadata_json
}
CIRCULATION_LOGS {
integer id PK
integer binder_id FK
text action
integer from_location_id FK
integer to_location_id FK
text actor_name
text department
text due_date
text notes
text created_at
}
AUDITS {
integer id PK
text title
integer location_id FK
text cabinet_filter
text auditor_name
text status
integer expected_count
integer verified_count
integer missing_count
text created_at
text completed_at
}
AUDIT_ITEMS {
integer id PK
integer audit_id FK
integer binder_id FK
text result
text scanned_at
text notes
}
RESERVED_STICKERS {
integer id PK
text binder_code UK
text qr_token UK
text status
text created_at
text used_at
}
OCR_DOCUMENT_SCHEMAS {
text document_type PK
integer schema_version PK
text display_name
text description
text detection_keywords_json
text fields_json
integer is_active
text created_at
}
ENGINE_RUNS {
integer id PK
text created_at
integer binder_id FK
text document_type
real type_confidence
text confidence
real page_rotation
text engine_name
text engine_version
text engine_device
integer engine_ms
integer image_width
integer image_height
integer line_count
text review_reasons_json
text field_evidence_json
text lines_json
text raw_text
}
FIELD_CORRECTIONS {
integer id PK
text created_at
integer binder_id FK
integer engine_run_id FK
text document_type
text field
text engine_value
text corrected_value
text raw_text
text operator_name
text exported_at
}
LOCATIONS ||--o{ BINDERS : "current location"
LOCATIONS ||--o{ BINDERS : "home location"
CATEGORIES ||--o{ BINDERS : "category"
BINDERS ||--o{ CIRCULATION_LOGS : "history"
LOCATIONS ||--o{ CIRCULATION_LOGS : "from/to"
AUDITS ||--o{ AUDIT_ITEMS : "items"
BINDERS ||--o{ AUDIT_ITEMS : "per binder"
LOCATIONS ||--o{ AUDITS : "scope"
RESERVED_STICKERS ||..|| BINDERS : "code/token uniqueness"
BINDERS ||--o{ ENGINE_RUNS : "reads"
ENGINE_RUNS ||--o{ FIELD_CORRECTIONS : "corrections"
BINDERS ||--o{ FIELD_CORRECTIONS : "source"
OCR_DOCUMENT_SCHEMAS ||..|| BINDERS : "document_type + schema_version"
```

**Diagram sources**
- [001-initial-schema.ts:5-99](file://migrations/001-initial-schema.ts#L5-L99)
- [002-ocr-document-schemas.ts:12-45](file://migrations/002-ocr-document-schemas.ts#L12-L45)
- [003-engine-runs.ts:11-38](file://migrations/003-engine-runs.ts#L11-L38)
- [004-field-corrections.ts:12-31](file://migrations/004-field-corrections.ts#L12-L31)

## Detailed Component Analysis

### Locations
Locations represent physical storage positions. Each row identifies a zone, cabinet, and shelf combination, which must be unique. Capacity defaults to 30 and can be described optionally. Timestamps are stored as ISO-like TEXT using SQLite datetime helpers.

Field definitions and constraints:
- id: INTEGER PRIMARY KEY AUTOINCREMENT
- zone: TEXT NOT NULL
- cabinet: TEXT NOT NULL
- shelf: TEXT NOT NULL
- capacity: INTEGER NOT NULL DEFAULT 30
- description: TEXT
- created_at: TEXT NOT NULL DEFAULT (datetime('now'))
- UNIQUE(zone, cabinet, shelf)

Business rules:
- A location cannot be duplicated by zone/cabinet/shelf.
- No explicit CHECK on capacity; application logic should enforce non-negative values.

Indexes:
- None defined explicitly beyond the composite unique constraint.

Common query patterns:
- Find all locations in a zone: SELECT * FROM locations WHERE zone = ?
- List cabinets and shelves within a zone: SELECT cabinet, shelf FROM locations WHERE zone = ?
- Capacity planning: SELECT zone, SUM(capacity) FROM locations GROUP BY zone

Sample data example:
- Zone: "A", Cabinet: "C1", Shelf: "S3", Capacity: 30

**Section sources**
- [001-initial-schema.ts:5-14](file://migrations/001-initial-schema.ts#L5-L14)

### Categories
Categories classify binders and provide a unique code prefix used when generating binder codes. Keywords may be stored as free-form TEXT.

Field definitions and constraints:
- id: INTEGER PRIMARY KEY AUTOINCREMENT
- name: TEXT NOT NULL
- code_prefix: TEXT NOT NULL UNIQUE
- keywords: TEXT NOT NULL DEFAULT ''
- description: TEXT
- created_at: TEXT NOT NULL DEFAULT (datetime('now'))

Business rules:
- Code prefixes must be globally unique across categories.

Indexes:
- Implicit index on code_prefix due to UNIQUE.

Common query patterns:
- Get category by prefix: SELECT * FROM categories WHERE code_prefix = ?
- List all categories: SELECT id, name, code_prefix FROM categories

Sample data example:
- Name: "Report of Checks Issued", Code Prefix: "RCI", Keywords: "checks issued report"

**Section sources**
- [001-initial-schema.ts:16-23](file://migrations/001-initial-schema.ts#L16-L23)

### Binders
Binders are the central entity. They link to a category and two locations: current location and home location. Lifecycle state is tracked via a status enum. OCR-related fields capture raw text, cover image path, document type, schema version, and structured metadata JSON.

Field definitions and constraints:
- id: INTEGER PRIMARY KEY AUTOINCREMENT
- binder_code: TEXT NOT NULL UNIQUE
- qr_token: TEXT NOT NULL UNIQUE
- title: TEXT NOT NULL
- unit_code: TEXT
- series_code: TEXT
- date_coverage: TEXT
- volume_info: TEXT
- ocr_raw_text: TEXT
- cover_image_path: TEXT
- category_id: INTEGER REFERENCES categories(id) ON DELETE SET NULL
- location_id: INTEGER REFERENCES locations(id) ON DELETE SET NULL
- home_location_id: INTEGER REFERENCES locations(id) ON DELETE SET NULL
- status: TEXT NOT NULL DEFAULT 'available' CHECK(status IN ('available', 'borrowed', 'relocated', 'missing'))
- current_borrower: TEXT
- borrower_dept: TEXT
- due_date: TEXT
- notes: TEXT
- created_at: TEXT NOT NULL DEFAULT (datetime('now'))
- updated_at: TEXT NOT NULL DEFAULT (datetime('now'))
- document_type: TEXT (added later)
- schema_version: INTEGER (added later)
- metadata_json: TEXT NOT NULL DEFAULT '{}'

Business rules:
- Binder code and QR token must be unique.
- Status must be one of the allowed values.
- Category and location links are soft-deletable via ON DELETE SET NULL.
- Metadata JSON is required but defaults to an empty object.

Indexes:
- idx_binders_status ON binders(status)
- idx_binders_category ON binders(category_id)
- idx_binders_location ON binders(location_id)
- idx_binders_document_schema ON binders(document_type, schema_version)

Common query patterns:
- List binders by status: SELECT * FROM binders WHERE status = ?
- Join with category and locations: SELECT b.*, c.name AS category_name, l.zone AS zone, l.cabinet AS cabinet, hl.cabinet AS home_cabinet FROM binders b LEFT JOIN categories c ON b.category_id = c.id LEFT JOIN locations l ON b.location_id = l.id LEFT JOIN locations hl ON b.home_location_id = hl.id
- Filter by document type and schema version: SELECT * FROM binders WHERE document_type = ? AND schema_version = ?

Sample data example:
- Binder Code: "RCI-0001", QR Token: "a1b2c3d4e5f6", Title: "Checks Issued Jan 2024", Category ID: 1, Location ID: 1, Home Location ID: 1, Status: "available", Document Type: "REPORT_CHECK_ISSUED", Schema Version: 1

**Section sources**
- [001-initial-schema.ts:25-46](file://migrations/001-initial-schema.ts#L25-L46)
- [002-ocr-document-schemas.ts:14-16](file://migrations/002-ocr-document-schemas.ts#L14-L16)
- [002-ocr-document-schemas.ts:33-34](file://migrations/002-ocr-document-schemas.ts#L33-L34)
- [001-initial-schema.ts:94-98](file://migrations/001-initial-schema.ts#L94-L98)
- [server.ts:244-262](file://server.ts#L244-L262)

### Circulation Logs
Circulation logs record every movement or lifecycle change for a binder. Actions are constrained to a specific set. Location transitions are captured via from_location_id and to_location_id.

Field definitions and constraints:
- id: INTEGER PRIMARY KEY AUTOINCREMENT
- binder_id: INTEGER NOT NULL REFERENCES binders(id) ON DELETE CASCADE
- action: TEXT NOT NULL CHECK(action IN ('indexed', 'pulled_out', 'borrowed', 'returned', 'relocated', 'audited', 'marked_missing'))
- from_location_id: INTEGER REFERENCES locations(id) ON DELETE SET NULL
- to_location_id: INTEGER REFERENCES locations(id) ON DELETE SET NULL
- actor_name: TEXT
- department: TEXT
- due_date: TEXT
- notes: TEXT
- created_at: TEXT NOT NULL DEFAULT (datetime('now'))

Business rules:
- Deleting a binder cascades deletion of its circulation logs.
- Action must be one of the allowed values.
- Location links are soft-deletable.

Indexes:
- idx_circulation_binder ON circulation_logs(binder_id)

Common query patterns:
- History for a binder: SELECT * FROM circulation_logs WHERE binder_id = ? ORDER BY created_at DESC
- Count actions by binder: SELECT action, COUNT(*) FROM circulation_logs WHERE binder_id = ? GROUP BY action
- Recent movements across all binders: SELECT * FROM circulation_logs ORDER BY created_at DESC LIMIT 50

Sample data example:
- Binder ID: 1, Action: "borrowed", From Location ID: 1, To Location ID: NULL, Actor Name: "Jane Doe", Department: "Finance", Due Date: "2024-02-28", Notes: "Out for review"

**Section sources**
- [001-initial-schema.ts:48-59](file://migrations/001-initial-schema.ts#L48-L59)
- [001-initial-schema.ts:97](file://migrations/001-initial-schema.ts#L97)

### Audits and Audit Items
Audits define a scope over a location and track counts of expected, verified, and missing binders. Audit items record per-binder results within an audit.

Audits fields and constraints:
- id: INTEGER PRIMARY KEY AUTOINCREMENT
- title: TEXT NOT NULL
- location_id: INTEGER REFERENCES locations(id) ON DELETE SET NULL
- cabinet_filter: TEXT
- auditor_name: TEXT NOT NULL
- status: TEXT NOT NULL DEFAULT 'in_progress' CHECK(status IN ('in_progress', 'completed'))
- expected_count: INTEGER NOT NULL DEFAULT 0
- verified_count: INTEGER NOT NULL DEFAULT 0
- missing_count: INTEGER NOT NULL DEFAULT 0
- created_at: TEXT NOT NULL DEFAULT (datetime('now'))
- completed_at: TEXT

Audit Items fields and constraints:
- id: INTEGER PRIMARY KEY AUTOINCREMENT
- audit_id: INTEGER NOT NULL REFERENCES audits(id) ON DELETE CASCADE
- binder_id: INTEGER NOT NULL REFERENCES binders(id) ON DELETE CASCADE
- result: TEXT NOT NULL DEFAULT 'pending' CHECK(result IN ('pending', 'verified', 'missing', 'misplaced'))
- scanned_at: TEXT
- notes: TEXT
- UNIQUE(audit_id, binder_id)

Business rules:
- An audit item can exist only once per audit and binder pair.
- Deleting an audit or binder cascades deletion of related audit items.
- Result must be one of the allowed values.

Indexes:
- Composite unique constraint on (audit_id, binder_id).

Common query patterns:
- Audit summary: SELECT a.*, COUNT(ai.id) AS item_count FROM audits a LEFT JOIN audit_items ai ON ai.audit_id = a.id GROUP BY a.id
- Pending items for an audit: SELECT ai.* FROM audit_items ai WHERE ai.audit_id = ? AND ai.result = 'pending'
- Misplaced binders: SELECT ai.binder_id, b.title FROM audit_items ai JOIN binders b ON b.id = ai.binder_id WHERE ai.result = 'misplaced'

Sample data example:
- Audit: Title "Q1 Physical Inventory", Location ID: 1, Auditor Name "John Smith", Status "completed", Expected Count 120, Verified Count 118, Missing Count 2
- Audit Item: Audit ID 1, Binder ID 5, Result "verified", Scanned At "2024-03-15T10:12:00"

**Section sources**
- [001-initial-schema.ts:61-83](file://migrations/001-initial-schema.ts#L61-L83)

### Reserved Stickers
Reserved stickers hold pre-generated binder codes and QR tokens before they are attached to binders. This supports batch printing and controlled issuance.

Field definitions and constraints:
- id: INTEGER PRIMARY KEY AUTOINCREMENT
- binder_code: TEXT NOT NULL UNIQUE
- qr_token: TEXT NOT NULL UNIQUE
- status: TEXT NOT NULL DEFAULT 'reserved' CHECK(status IN ('reserved', 'used'))
- created_at: TEXT NOT NULL DEFAULT (datetime('now'))
- used_at: TEXT

Business rules:
- Both binder_code and qr_token must be unique.
- Status must be one of the allowed values.

Indexes:
- idx_reserved_stickers_status ON reserved_stickers(status)

Common query patterns:
- Reserve a batch: INSERT INTO reserved_stickers (binder_code, qr_token, status) VALUES (?, ?, 'reserved')
- List available stickers: SELECT * FROM reserved_stickers WHERE status = 'reserved'
- Mark a sticker used: UPDATE reserved_stickers SET status = 'used', used_at = datetime('now') WHERE qr_token = ?

Sample data example:
- Binder Code: "RCI-0001", QR Token: "a1b2c3d4e5f6", Status: "reserved", Created At: "2024-01-10T09:00:00"

**Section sources**
- [001-initial-schema.ts:85-92](file://migrations/001-initial-schema.ts#L85-L92)
- [001-initial-schema.ts:98](file://migrations/001-initial-schema.ts#L98)
- [server.ts:1155-1182](file://server.ts#L1155-L1182)

### OCR Document Schemas
OCR document schemas define versioned templates for recognized document types. Each document type has a primary key composed of document_type and schema_version. Active schemas are selected via a conditional unique index.

Field definitions and constraints:
- document_type: TEXT NOT NULL
- schema_version: INTEGER NOT NULL CHECK(schema_version > 0)
- display_name: TEXT NOT NULL
- description: TEXT NOT NULL DEFAULT ''
- detection_keywords_json: TEXT NOT NULL DEFAULT '[]'
- fields_json: TEXT NOT NULL DEFAULT '[]'
- is_active: INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN (0, 1))
- created_at: TEXT NOT NULL DEFAULT (datetime('now'))
- PRIMARY KEY (document_type, schema_version)
- UNIQUE INDEX on (document_type) WHERE is_active = 1

Business rules:
- Only one active schema per document type.
- Schema versions must be positive integers.
- Active flag must be 0 or 1.

Indexes:
- idx_ocr_document_schemas_active ON ocr_document_schemas(document_type) WHERE is_active = 1
- idx_binders_document_schema ON binders(document_type, schema_version)

Common query patterns:
- Fetch active schema for a document type: SELECT * FROM ocr_document_schemas WHERE document_type = ? AND is_active = 1
- List all schemas: SELECT document_type, schema_version, display_name FROM ocr_document_schemas ORDER BY document_type, schema_version

Sample data example:
- Document Type: "REPORT_CHECK_ISSUED", Schema Version: 1, Display Name: "Report of Checks Issued", Is Active: 1

**Section sources**
- [002-ocr-document-schemas.ts:12-45](file://migrations/002-ocr-document-schemas.ts#L12-L45)

### Engine Runs
Engine runs store the complete output of each cover read, including confidence, rotation, engine details, image dimensions, line count, review reasons, field evidence, lines, and raw text.

Field definitions and constraints:
- id: INTEGER PRIMARY KEY AUTOINCREMENT
- created_at: TEXT NOT NULL DEFAULT (datetime('now'))
- binder_id: INTEGER REFERENCES binders(id) ON DELETE SET NULL
- document_type: TEXT NOT NULL DEFAULT 'UNKNOWN'
- type_confidence: REAL NOT NULL DEFAULT 0
- confidence: TEXT NOT NULL DEFAULT 'low' CHECK(confidence IN ('high', 'medium', 'low'))
- page_rotation: REAL NOT NULL DEFAULT 0
- engine_name: TEXT NOT NULL DEFAULT ''
- engine_version: TEXT NOT NULL DEFAULT ''
- engine_device: TEXT NOT NULL DEFAULT ''
- engine_ms: INTEGER NOT NULL DEFAULT 0
- image_width: INTEGER NOT NULL DEFAULT 0
- image_height: INTEGER NOT NULL DEFAULT 0
- line_count: INTEGER NOT NULL DEFAULT 0
- review_reasons_json: TEXT NOT NULL DEFAULT '[]'
- field_evidence_json: TEXT NOT NULL DEFAULT '{}'
- lines_json: TEXT NOT NULL DEFAULT '[]'
- raw_text: TEXT NOT NULL DEFAULT ''

Business rules:
- Confidence must be one of the allowed values.
- JSON fields default to safe empty structures.

Indexes:
- idx_engine_runs_created_at ON engine_runs(created_at)
- idx_engine_runs_binder ON engine_runs(binder_id)
- idx_engine_runs_type ON engine_runs(document_type)

Common query patterns:
- Latest run for a binder: SELECT * FROM engine_runs WHERE binder_id = ? ORDER BY created_at DESC LIMIT 1
- Low-confidence reads: SELECT * FROM engine_runs WHERE confidence = 'low'
- Performance analysis: SELECT AVG(engine_ms), MAX(engine_ms) FROM engine_runs

Sample data example:
- Binder ID: 1, Document Type: "REPORT_CHECK_ISSUED", Confidence: "medium", Page Rotation: 0.0, Engine MS: 1234, Line Count: 12, Raw Text: "..."

**Section sources**
- [003-engine-runs.ts:11-38](file://migrations/003-engine-runs.ts#L11-L38)

### Field Corrections
Field corrections capture human edits to OCR-extracted fields. Each row records the original engine value, the corrected value, and the raw transcript. Exported_at allows incremental export to the training corpus.

Field definitions and constraints:
- id: INTEGER PRIMARY KEY AUTOINCREMENT
- created_at: TEXT NOT NULL DEFAULT (datetime('now'))
- binder_id: INTEGER REFERENCES binders(id) ON DELETE SET NULL
- engine_run_id: INTEGER REFERENCES engine_runs(id) ON DELETE SET NULL
- document_type: TEXT NOT NULL DEFAULT 'UNKNOWN'
- field: TEXT NOT NULL
- engine_value: TEXT NOT NULL DEFAULT ''
- corrected_value: TEXT NOT NULL DEFAULT ''
- raw_text: TEXT NOT NULL DEFAULT ''
- operator_name: TEXT NOT NULL DEFAULT ''
- exported_at: TEXT

Business rules:
- Soft deletes propagate to binder and engine run links.
- Exported_at enables one-time export to dataset builders.

Indexes:
- idx_field_corrections_pending ON field_corrections(exported_at)
- idx_field_corrections_binder ON field_corrections(binder_id)

Common query patterns:
- Pending corrections: SELECT * FROM field_corrections WHERE exported_at IS NULL
- Corrections for a binder: SELECT * FROM field_corrections WHERE binder_id = ?
- Export new corrections: SELECT * FROM field_corrections WHERE exported_at IS NULL

Sample data example:
- Binder ID: 1, Engine Run ID: 1, Field: "date_coverage", Engine Value: "202401", Corrected Value: "2024-01", Operator Name: "Jane Doe", Exported At: NULL

**Section sources**
- [004-field-corrections.ts:12-31](file://migrations/004-field-corrections.ts#L12-L31)

## Dependency Analysis
The dependency graph below highlights foreign key relationships and cascade behaviors.

```mermaid
graph LR
LOCATIONS["locations"]
CATEGORIES["categories"]
BINDERS["binders"]
CIRCULATION["circulation_logs"]
AUDITS["audits"]
AUDIT_ITEMS["audit_items"]
STICKERS["reserved_stickers"]
SCHEMAS["ocr_document_schemas"]
RUNS["engine_runs"]
CORRECTIONS["field_corrections"]
LOCATIONS --> BINDERS
LOCATIONS --> CIRCULATION
LOCATIONS --> AUDITS
CATEGORIES --> BINDERS
BINDERS --> CIRCULATION
BINDERS --> AUDIT_ITEMS
AUDITS --> AUDIT_ITEMS
BINDERS --> RUNS
RUNS --> CORRECTIONS
BINDERS --> CORRECTIONS
SCHEMAS --> BINDERS
```

Referential integrity and cascade behavior:
- binders.category_id → categories.id: ON DELETE SET NULL
- binders.location_id → locations.id: ON DELETE SET NULL
- binders.home_location_id → locations.id: ON DELETE SET NULL
- circulation_logs.binder_id → binders.id: ON DELETE CASCADE
- circulation_logs.from_location_id → locations.id: ON DELETE SET NULL
- circulation_logs.to_location_id → locations.id: ON DELETE SET NULL
- audits.location_id → locations.id: ON DELETE SET NULL
- audit_items.audit_id → audits.id: ON DELETE CASCADE
- audit_items.binder_id → binders.id: ON DELETE CASCADE
- engine_runs.binder_id → binders.id: ON DELETE SET NULL
- field_corrections.binder_id → binders.id: ON DELETE SET NULL
- field_corrections.engine_run_id → engine_runs.id: ON DELETE SET NULL

Indexes supporting performance:
- binders: status, category_id, location_id, (document_type, schema_version)
- circulation_logs: binder_id
- reserved_stickers: status
- engine_runs: created_at, binder_id, document_type
- field_corrections: exported_at, binder_id
- ocr_document_schemas: active conditional index on (document_type)

**Diagram sources**
- [001-initial-schema.ts:25-99](file://migrations/001-initial-schema.ts#L25-L99)
- [002-ocr-document-schemas.ts:12-45](file://migrations/002-ocr-document-schemas.ts#L12-L45)
- [003-engine-runs.ts:11-38](file://migrations/003-engine-runs.ts#L11-L38)
- [004-field-corrections.ts:12-31](file://migrations/004-field-corrections.ts#L12-L31)

**Section sources**
- [001-initial-schema.ts:25-99](file://migrations/001-initial-schema.ts#L25-L99)
- [002-ocr-document-schemas.ts:12-45](file://migrations/002-ocr-document-schemas.ts#L12-L45)
- [003-engine-runs.ts:11-38](file://migrations/003-engine-runs.ts#L11-L38)
- [004-field-corrections.ts:12-31](file://migrations/004-field-corrections.ts#L12-L31)

## Performance Considerations
- Use existing indexes for filtering and joining:
  - binders.status, binders.category_id, binders.location_id, binders.(document_type, schema_version)
  - circulation_logs.binder_id
  - reserved_stickers.status
  - engine_runs.created_at, engine_runs.binder_id, engine_runs.document_type
  - field_corrections.exported_at, field_corrections.binder_id
- Prefer parameterized queries and avoid selecting unnecessary columns.
- Batch insertions for sticker reservation reduce transaction overhead.
- Avoid scanning large JSON blobs; filter early and limit results.
- For audit summaries, aggregate with GROUP BY and join only necessary columns.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- Duplicate binder code or QR token:
  - Cause: Insert violates UNIQUE constraints on binders.binder_code or binders.qr_token, or reserved_stickers.binder_code / reserved_stickers.qr_token.
  - Resolution: Ensure generated codes and tokens are unique; use the reserve endpoint to generate tokens safely.
- Invalid status values:
  - Cause: CHECK constraints on binders.status, circulation_logs.action, audits.status, audit_items.result, reserved_stickers.status, engine_runs.confidence.
  - Resolution: Use only allowed values; validate input before writing.
- Orphaned location references:
  - Cause: Deleting a location sets nullable foreign keys to NULL rather than cascading.
  - Resolution: Update dependent rows or handle NULLs in queries.
- Audit item duplication:
  - Cause: UNIQUE(audit_id, binder_id) violated.
  - Resolution: Upsert or check existence before insert.
- JSON parsing errors:
  - Cause: Malformed metadata_json, review_reasons_json, field_evidence_json, lines_json.
  - Resolution: Validate JSON structure on write; server-side parsers return safe defaults.

Operational tips:
- Inspect pending field corrections using exported_at IS NULL.
- Monitor low-confidence engine runs to identify problematic covers.
- Use circulation log timestamps to reconstruct timelines.

**Section sources**
- [001-initial-schema.ts:25-99](file://migrations/001-initial-schema.ts#L25-L99)
- [002-ocr-document-schemas.ts:12-45](file://migrations/002-ocr-document-schemas.ts#L12-L45)
- [003-engine-runs.ts:11-38](file://migrations/003-engine-runs.ts#L11-L38)
- [004-field-corrections.ts:12-31](file://migrations/004-field-corrections.ts#L12-L31)
- [server.ts:221-242](file://server.ts#L221-L242)

## Conclusion
The database model enforces strong referential integrity and clear business rules through CHECK constraints, unique constraints, and foreign key behaviors. Binders connect to categories and locations, while circulation logs, audits, and audit items provide traceability. Reserved stickers support controlled issuance, and OCR document schemas, engine runs, and field corrections enable a learning loop grounded in structured correction data. Indexes target the most common access patterns, and careful querying ensures efficient retrieval across the binder registry.

[No sources needed since this section summarizes without analyzing specific files]