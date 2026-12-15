# Database Operations and Schema Management

<cite>
**Referenced Files in This Document**
- [migrate.ts](file://migrate.ts)
- [server.ts](file://server.ts)
- [001-initial-schema.ts](file://migrations/001-initial-schema.ts)
- [002-ocr-document-schemas.ts](file://migrations/002-ocr-document-schemas.ts)
- [003-engine-runs.ts](file://migrations/003-engine-runs.ts)
- [004-field-corrections.ts](file://migrations/004-field-corrections.ts)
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
This document explains how the application uses better-sqlite3 for database operations, schema evolution, and data validation. It covers table relationships, query patterns for binder search, location management, and circulation tracking, as well as transaction handling and the migration system that ensures backward-compatible schema versioning.

## Project Structure
The database layer is implemented through:
- A standalone migration runner used during setup or maintenance.
- An Express server that initializes the database, applies migrations, and exposes API endpoints that perform queries and updates.
- Migration scripts that define tables, indexes, and seed data.

```mermaid
graph TB
subgraph "Runtime"
Server["Express Server<br/>server.ts"]
DB["better-sqlite3 Connection<br/>WAL + Foreign Keys"]
end
subgraph "Migrations"
M001["001-initial-schema.ts"]
M002["002-ocr-document-schemas.ts"]
M003["003-engine-runs.ts"]
M004["004-field-corrections.ts"]
end
subgraph "CLI"
Migrator["Standalone Migrator<br/>migrate.ts"]
end
Server --> DB
Server --> M001
Server --> M002
Server --> M003
Server --> M004
Migrator --> DB
Migrator --> M001
Migrator --> M002
```

**Diagram sources**
- [server.ts:74-113](file://server.ts#L74-L113)
- [migrate.ts:16-44](file://migrate.ts#L16-L44)
- [001-initial-schema.ts:3-100](file://migrations/001-initial-schema.ts#L3-L100)
- [002-ocr-document-schemas.ts:12-45](file://migrations/002-ocr-document-schemas.ts#L12-L45)
- [003-engine-runs.ts:11-38](file://migrations/003-engine-runs.ts#L11-L38)
- [004-field-corrections.ts:12-31](file://migrations/004-field-corrections.ts#L12-L31)

**Section sources**
- [server.ts:74-113](file://server.ts#L74-L113)
- [migrate.ts:16-44](file://migrate.ts#L16-L44)

## Core Components
- Database connection and pragmas: WAL journal mode and foreign key enforcement are enabled at startup.
- Migration registry: The server and CLI both check a `schema_migrations` table to apply only unapplied migrations.
- Schema definitions: Initial tables, OCR schemas, engine run logs, and field corrections are defined in migration files.
- Query builders: Binder listing, QR lookup, and location aggregation use prepared statements with parameterized filters.
- Validation: OCR schema inputs and binder metadata are validated against stored field definitions.

Key responsibilities:
- Migrations ensure idempotent schema evolution.
- Server routes provide read/write access while enforcing constraints and validations.
- Indexes support efficient searches across binders, locations, and logs.

**Section sources**
- [server.ts:74-113](file://server.ts#L74-L113)
- [001-initial-schema.ts:3-100](file://migrations/001-initial-schema.ts#L3-L100)
- [002-ocr-document-schemas.ts:12-45](file://migrations/002-ocr-document-schemas.ts#L12-L45)
- [003-engine-runs.ts:11-38](file://migrations/003-engine-runs.ts#L11-L38)
- [004-field-corrections.ts:12-31](file://migrations/004-field-corrections.ts#L12-L31)

## Architecture Overview
The runtime architecture centers on an Express server backed by a single SQLite database. Migrations are applied once per migration ID, guarded by a `schema_migrations` registry. Queries are parameterized and grouped into reusable SQL fragments for binder selection and joins.

```mermaid
sequenceDiagram
participant Client as "Client"
participant Server as "Express Server"
participant DB as "SQLite (better-sqlite3)"
participant Mig as "Migration Registry"
Client->>Server : "HTTP Request"
Server->>DB : "Open connection, set WAL + FK"
Server->>Mig : "Check schema_migrations"
Mig-->>Server : "Applied IDs"
Server->>DB : "Apply pending migrations"
Server->>DB : "Execute prepared query"
DB-->>Server : "Rows / Result"
Server-->>Client : "JSON Response"
```

**Diagram sources**
- [server.ts:74-113](file://server.ts#L74-L113)
- [migrate.ts:21-42](file://migrate.ts#L21-L42)

## Detailed Component Analysis

### Schema Evolution and Migration System
- Migration runner:
  - Ensures `schema_migrations` exists.
  - Iterates over registered migrations, skipping already applied ones.
  - Wraps each migration’s DDL/DML in a transaction and records its ID upon success.
- Server-side initialization:
  - Creates the same registry table if missing.
  - Applies migrations conditionally by ID, using transactions around each migration.
- Backward compatibility:
  - New columns are added via ALTER TABLE.
  - Existing rows receive defaults where needed.
  - Versioned OCR schemas allow multiple versions per document type.

```mermaid
flowchart TD
Start(["Start"]) --> EnsureRegistry["Ensure schema_migrations table"]
EnsureRegistry --> LoadMigrations["Load migration functions"]
LoadMigrations --> ForEach{"For each migration"}
ForEach --> |Already applied| Next["Skip"]
ForEach --> |Not applied| RunTx["Begin transaction"]
RunTx --> ApplyDDL["Run migration.up(db)"]
ApplyDDL --> Record["INSERT migration id"]
Record --> Commit["Commit transaction"]
Commit --> Next
Next --> End(["Done"])
```

**Diagram sources**
- [migrate.ts:21-42](file://migrate.ts#L21-L42)
- [server.ts:78-113](file://server.ts#L78-L113)

**Section sources**
- [migrate.ts:16-44](file://migrate.ts#L16-L44)
- [server.ts:74-113](file://server.ts#L74-L113)
- [001-initial-schema.ts:3-100](file://migrations/001-initial-schema.ts#L3-L100)
- [002-ocr-document-schemas.ts:12-45](file://migrations/002-ocr-document-schemas.ts#L12-L45)
- [003-engine-runs.ts:11-38](file://migrations/003-engine-runs.ts#L11-L38)
- [004-field-corrections.ts:12-31](file://migrations/004-field-corrections.ts#L12-L31)

### Table Relationships and Data Model
- Locations: Physical storage units with zone, cabinet, shelf, capacity, and description.
- Categories: Logical groupings with name, code prefix, keywords, and description.
- Binders: Core entity referencing category and optional current/home locations; includes status, borrower info, due date, notes, OCR text, cover image path, and JSON metadata.
- Circulation Logs: Audit trail for binder movements and actions with from/to locations.
- Audits and Audit Items: Inventory audits with counts and per-binder results.
- Reserved Stickers: Pre-printed sequential QR stickers reserved before use.
- OCR Document Schemas: Versioned metadata schemas per document type with active flag.
- Engine Runs: Recognition results and evidence for retraining.
- Field Corrections: Human corrections paired with engine values and raw text.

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
text document_type
integer schema_version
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
BINDERS ||--o{ CIRCULATION_LOGS : "has logs"
LOCATIONS ||--o{ CIRCULATION_LOGS : "from/to"
AUDITS ||--o{ AUDIT_ITEMS : "contains items"
AUDIT_ITEMS }o--|| BINDERS : "audited"
BINDERS ||--o{ ENGINE_RUNS : "recognized"
ENGINE_RUNS ||--o{ FIELD_CORRECTIONS : "corrected"
BINDERS ||--o{ FIELD_CORRECTIONS : "corrected"
```

**Diagram sources**
- [001-initial-schema.ts:3-100](file://migrations/001-initial-schema.ts#L3-L100)
- [002-ocr-document-schemas.ts:12-45](file://migrations/002-ocr-document-schemas.ts#L12-L45)
- [003-engine-runs.ts:11-38](file://migrations/003-engine-runs.ts#L11-L38)
- [004-field-corrections.ts:12-31](file://migrations/004-field-corrections.ts#L12-L31)

### Binder Search Patterns
Binder search supports multi-field full-text-like filtering using LIKE clauses, plus exact filters for status, category, location, and cabinet. Results include joined category, current location, home location, and active OCR schema fields.

Key behaviors:
- Optional search across title, codes, tokens, unit/series/date coverage, metadata JSON, OCR text, borrower, and location labels.
- Status filter constrained to allowed values.
- Category and location filters use integer IDs.
- Cabinet filter matches current location cabinet.
- Overdue-only filter restricts to borrowed binders with past due dates.
- Sorting supports title, binder code, status, timestamps, and location.

```mermaid
flowchart TD
Q(["Query Params"]) --> BuildWhere["Build WHERE clauses"]
BuildWhere --> Search{"Search provided?"}
Search --> |Yes| AddLike["Add LIKE across multiple columns"]
Search --> |No| SkipLike["Skip LIKE"]
AddLike --> Filters["Add status/category/location/cabinet filters"]
SkipLike --> Filters
Filters --> Sort["Resolve sort column/direction"]
Sort --> Execute["Execute prepared SELECT with JOINs"]
Execute --> Map["Map rows to response shape"]
Map --> Return(["Return JSON"])
```

**Diagram sources**
- [server.ts:958-1034](file://server.ts#L958-L1034)
- [server.ts:244-262](file://server.ts#L244-L262)

**Section sources**
- [server.ts:958-1034](file://server.ts#L958-L1034)
- [server.ts:244-262](file://server.ts#L244-L262)

### Location Management
Locations expose CRUD endpoints and aggregate binder counts and availability per location. Aggregation groups by location and sums available binders based on status.

Key behaviors:
- List locations with binder count and available count.
- Create locations with default zone and capacity when not provided.
- Group and order by zone, cabinet, shelf.

```mermaid
sequenceDiagram
participant UI as "UI"
participant API as "Locations API"
participant DB as "SQLite"
UI->>API : "GET /api/locations"
API->>DB : "SELECT with COUNT and SUM GROUP BY"
DB-->>API : "Rows with aggregates"
API-->>UI : "Location list with counts"
```

**Diagram sources**
- [server.ts:1854-1880](file://server.ts#L1854-L1880)

**Section sources**
- [server.ts:1854-1880](file://server.ts#L1854-L1880)

### Circulation Tracking
Circulation logs record every significant binder action with optional from/to locations, actors, departments, due dates, and notes. Retrieval endpoints join log entries with location details and return them ordered by recency.

Key behaviors:
- Log actions include indexed, pulled out, borrowed, returned, relocated, audited, marked missing.
- Lookup by QR token or binder ID returns binder plus timeline of logs.
- Recent movements endpoint shows last few logs with location labels.

```mermaid
sequenceDiagram
participant Scanner as "Scanner"
participant API as "Binder Lookup API"
participant DB as "SQLite"
Scanner->>API : "GET /api/binders/by-qr/ : token"
API->>DB : "Find binder by token/code"
DB-->>API : "Binder row"
API->>DB : "Select circulation_logs for binder"
DB-->>API : "Logs with location labels"
API-->>Scanner : "Binder + Timeline"
```

**Diagram sources**
- [server.ts:1036-1083](file://server.ts#L1036-L1083)
- [server.ts:1085-1125](file://server.ts#L1085-L1125)

**Section sources**
- [server.ts:1036-1083](file://server.ts#L1036-L1083)
- [server.ts:1085-1125](file://server.ts#L1085-L1125)

### OCR Schema Validation and Metadata Rules
OCR schemas define document types, versions, display names, descriptions, detection keywords, and field definitions. Inputs are validated before insertion or update. Binder metadata is validated against the active schema version.

Validation rules:
- Document type must match uppercase identifier pattern and not be reserved.
- Display name required and length-limited; description limited.
- Detection keywords limited in count and length; custom types require at least one keyword.
- Fields limited in count; keys must be lowercase identifiers; reserved keys disallowed; duplicates rejected.
- Field types restricted to text, date, number, boolean, select; options allowed only for select.
- Required fields enforced; select values must be from options; boolean values must be Yes/No; numeric values must parse.

Schema evolution:
- Insert creates version 1; update deactivates previous active schema and inserts next version.
- Active index enforces uniqueness per document type among active schemas.

```mermaid
flowchart TD
Input(["Schema Input"]) --> ValidateType["Validate document type"]
ValidateType --> ValidateMeta["Validate displayName/description"]
ValidateMeta --> ValidateKeywords["Validate detection keywords"]
ValidateKeywords --> ValidateFields["Validate fields array"]
ValidateFields --> TypeChecks{"Field type checks"}
TypeChecks --> |select| Options["Validate options"]
TypeChecks --> |boolean| Bool["Validate Yes/No"]
TypeChecks --> |number| Num["Validate numeric"]
TypeChecks --> |text/date| Pass["Pass"]
Options --> Persist["Persist schema/version"]
Bool --> Persist
Num --> Persist
Pass --> Persist
```

**Diagram sources**
- [server.ts:333-435](file://server.ts#L333-L435)
- [server.ts:453-508](file://server.ts#L453-L508)
- [server.ts:636-679](file://server.ts#L636-L679)

**Section sources**
- [server.ts:333-435](file://server.ts#L333-L435)
- [server.ts:453-508](file://server.ts#L453-L508)
- [server.ts:636-679](file://server.ts#L636-L679)

### Transaction Handling
- Standalone migrator wraps all migrations in a single transaction to ensure atomicity.
- Server applies each migration within its own transaction, recording the migration ID only after successful execution.
- OCR schema updates deactivate the previous active schema and insert the new version atomically.

```mermaid
sequenceDiagram
participant Runner as "Runner"
participant DB as "SQLite"
Runner->>DB : "BEGIN TRANSACTION"
Runner->>DB : "migration.up(db)"
DB-->>Runner : "Success/Failure"
alt Success
Runner->>DB : "INSERT schema_migrations(id)"
Runner->>DB : "COMMIT"
else Failure
Runner->>DB : "ROLLBACK"
end
```

**Diagram sources**
- [migrate.ts:33-42](file://migrate.ts#L33-L42)
- [server.ts:88-113](file://server.ts#L88-L113)
- [server.ts:650-669](file://server.ts#L650-L669)

**Section sources**
- [migrate.ts:33-42](file://migrate.ts#L33-L42)
- [server.ts:88-113](file://server.ts#L88-L113)
- [server.ts:650-669](file://server.ts#L650-L669)

## Dependency Analysis
- Server depends on better-sqlite3 for synchronous database operations.
- Server imports migration modules directly and executes their `up` functions.
- Migrations depend only on better-sqlite3 types and execute DDL/DML.
- CLI migrator mirrors server behavior but runs independently.

```mermaid
graph LR
Server["server.ts"] --> BetterSql["better-sqlite3"]
Server --> M001["001-initial-schema.ts"]
Server --> M002["002-ocr-document-schemas.ts"]
Server --> M003["003-engine-runs.ts"]
Server --> M004["004-field-corrections.ts"]
Migrator["migrate.ts"] --> BetterSql
Migrator --> M001
Migrator --> M002
```

**Diagram sources**
- [server.ts:1-12](file://server.ts#L1-L12)
- [migrate.ts:1-8](file://migrate.ts#L1-L8)

**Section sources**
- [server.ts:1-12](file://server.ts#L1-L12)
- [migrate.ts:1-8](file://migrate.ts#L1-L8)

## Performance Considerations
- WAL journal mode improves concurrency and reduces locking contention.
- Foreign keys are enforced to maintain referential integrity.
- Indexes:
  - `binders`: status, category_id, location_id, document_type+schema_version.
  - `circulation_logs`: binder_id.
  - `ocr_document_schemas`: unique active index on document_type.
  - `engine_runs`: created_at, binder_id, document_type.
  - `field_corrections`: exported_at, binder_id.
  - `reserved_stickers`: status.
- Parameterized queries prevent injection and enable plan reuse.
- Aggregations for locations use GROUP BY with computed counts.

Recommendations:
- Keep search terms specific to leverage indexes where possible.
- Avoid leading wildcard LIKE on large columns unless necessary.
- Monitor WAL size and checkpoint periodically under heavy write loads.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- Migration failures:
  - Check `schema_migrations` for partial records.
  - Re-run migrator; it skips already applied IDs.
- Constraint violations:
  - Ensure foreign keys reference existing rows or rely on ON DELETE SET NULL semantics.
  - Verify CHECK constraints for status, action, confidence, and is_active.
- OCR schema conflicts:
  - Duplicate active schema per document type is prevented by unique index.
  - Update flow deactivates previous active schema before inserting next version.
- Binder metadata validation errors:
  - Ensure document_type, schema_version, and metadata are supplied together.
  - Validate field keys, types, requiredness, and option sets.

Operational tips:
- Use `/api/engine/config` to verify engine settings.
- Warm up the OCR engine before scanning to avoid cold-start latency.
- Inspect recent circulation logs to trace binder movements.

**Section sources**
- [server.ts:78-113](file://server.ts#L78-L113)
- [server.ts:333-435](file://server.ts#L333-L435)
- [server.ts:453-508](file://server.ts#L453-L508)
- [server.ts:636-679](file://server.ts#L636-L679)

## Conclusion
The application uses a robust migration-driven schema evolution model with better-sqlite3, ensuring consistent state transitions and backward compatibility. Binder search, location management, and circulation tracking are implemented with parameterized queries and strategic indexes. OCR schema validation and metadata rules enforce data quality, while transactions guarantee atomicity during critical updates.

[No sources needed since this section summarizes without analyzing specific files]