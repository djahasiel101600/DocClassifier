# Migration System and Procedures

<cite>
**Referenced Files in This Document**
- [migrate.ts](file://migrate.ts)
- [server.ts](file://server.ts)
- [001-initial-schema.ts](file://migrations/001-initial-schema.ts)
- [002-ocr-document-schemas.ts](file://migrations/002-ocr-document-schemas.ts)
- [003-engine-runs.ts](file://migrations/003-engine-runs.ts)
- [004-field-corrections.ts](file://migrations/004-field-corrections.ts)
- [005-circulation-log-actions.ts](file://migrations/005-circulation-log-actions.ts)
- [package.json](file://package.json)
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
This document explains the database migration system used by the application, including how migrations are structured, versioned, executed, and maintained across environments. It provides step-by-step guidance for creating new migrations, evolving schemas safely, handling rollbacks conceptually, and ensuring consistency between development and production. The system uses a simple SQLite schema registry to track applied migrations and executes each migration exactly once within a transaction.

## Project Structure
The migration system is implemented as:
- A standalone CLI script that applies pending migrations on demand
- Inline migration execution at server startup to ensure the database is current before serving requests
- Individual migration modules that export an up function to apply schema changes

```mermaid
graph TB
A["CLI Entry<br/>migrate.ts"] --> B["Migration Registry<br/>migrate.ts"]
B --> C["001-initial-schema.ts"]
B --> D["002-ocr-document-schemas.ts"]
E["Server Startup<br/>server.ts"] --> F["Inline Migrations<br/>server.ts"]
F --> C
F --> D
F --> G["003-engine-runs.ts"]
F --> H["004-field-corrections.ts"]
F --> I["005-circulation-log-actions.ts"]
J["SQLite DB<br/>schema_migrations table"] -. tracks .-> B
J -. tracks .-> F
```

**Diagram sources**
- [migrate.ts:1-45](file://migrate.ts#L1-L45)
- [server.ts:74-113](file://server.ts#L74-L113)
- [001-initial-schema.ts:1-101](file://migrations/001-initial-schema.ts#L1-L101)
- [002-ocr-document-schemas.ts:1-46](file://migrations/002-ocr-document-schemas.ts#L1-L46)
- [003-engine-runs.ts:1-39](file://migrations/003-engine-runs.ts#L1-L39)
- [004-field-corrections.ts:1-32](file://migrations/004-field-corrections.ts#L1-L32)
- [005-circulation-log-actions.ts:1-38](file://migrations/005-circulation-log-actions.ts#L1-L38)

**Section sources**
- [migrate.ts:1-45](file://migrate.ts#L1-L45)
- [server.ts:74-113](file://server.ts#L74-L113)

## Core Components
- Migration runner (CLI): Reads environment configuration, opens the SQLite database, ensures the schema registry exists, and applies unapplied migrations in order.
- Server bootstrap: Re-applies the same migration logic at startup so running servers always have a consistent schema.
- Migration modules: Each file exports an up(db) function containing idempotent SQL statements to evolve the schema.

Key responsibilities:
- Version tracking via a schema_migrations table
- Transactional execution per migration
- Deterministic ordering by migration id
- Safe defaults and constraints to maintain data integrity

**Section sources**
- [migrate.ts:1-45](file://migrate.ts#L1-L45)
- [server.ts:74-113](file://server.ts#L74-L113)

## Architecture Overview
The migration architecture consists of two entry points that share the same migration modules and registry pattern:

- CLI mode: Run manually to migrate a database file path configured via environment variables.
- Server mode: Execute migrations during process initialization before any API routes are served.

```mermaid
sequenceDiagram
participant Dev as "Developer"
participant CLI as "migrate.ts"
participant Srv as "server.ts"
participant DB as "SQLite (schema_migrations)"
participant Mig as "Migration Modules"
Note over Dev,DB : Manual run
Dev->>CLI : npm run migrate
CLI->>DB : Ensure schema_migrations exists
CLI->>Mig : Load migration functions
loop For each migration
CLI->>DB : Check if migration applied
alt Not applied
CLI->>Mig : Call up(db)
Mig-->>CLI : Apply SQL
CLI->>DB : Record migration id
else Applied
CLI->>DB : Skip
end
end
Note over Dev,DB : Server start
Dev->>Srv : Start server
Srv->>DB : Ensure schema_migrations exists
Srv->>Mig : Load migration functions
loop For each migration
Srv->>DB : Check if migration applied
alt Not applied
Srv->>Mig : Call up(db)
Mig-->>Srv : Apply SQL
Srv->>DB : Record migration id
else Applied
Srv->>DB : Skip
end
end
```

**Diagram sources**
- [migrate.ts:1-45](file://migrate.ts#L1-L45)
- [server.ts:74-113](file://server.ts#L74-L113)

## Detailed Component Analysis

### Migration Runner (CLI)
The CLI script:
- Loads environment configuration and resolves the database path
- Enables WAL journaling and foreign keys
- Creates the schema_migrations registry table if missing
- Defines a migration list with ids and up functions
- Executes migrations inside a single transaction, skipping already applied ones
- Logs completion and closes the connection

```mermaid
flowchart TD
Start(["Start CLI"]) --> Init["Initialize DB<br/>WAL + FKs"]
Init --> Registry["Ensure schema_migrations"]
Registry --> List["Build migration list"]
List --> Loop{"Next migration?"}
Loop --> |No| End(["Close DB"])
Loop --> |Yes| Check{"Applied?"}
Check --> |Yes| Loop
Check --> |No| Apply["Run up(db)"]
Apply --> Record["Insert migration id"]
Record --> Loop
```

**Diagram sources**
- [migrate.ts:1-45](file://migrate.ts#L1-L45)

**Section sources**
- [migrate.ts:1-45](file://migrate.ts#L1-L45)

### Server Bootstrap
At startup, the server:
- Opens the database and enables WAL and foreign keys
- Ensures the schema_migrations table exists
- Applies migrations 001 and 002 inline, then iterates through 003, 004, and 005
- Wraps each migration in a transaction and records its id after success

```mermaid
flowchart TD
SrvStart(["Server Start"]) --> OpenDB["Open DB<br/>WAL + FKs"]
OpenDB --> EnsureReg["Ensure schema_migrations"]
EnsureReg --> Apply001{"001 applied?"}
Apply001 --> |No| Run001["Run 001 up()"]
Run001 --> Mark001["Mark 001 applied"]
Apply001 --> |Yes| Apply002
Mark001 --> Apply002{"002 applied?"}
Apply002 --> |No| Run002["Run 002 up()"]
Run002 --> Mark002["Mark 002 applied"]
Apply002 --> |Yes| Iterate["Iterate 003..005"]
Mark002 --> Iterate
Iterate --> Next{"Next migration?"}
Next --> |No| Ready(["Serve APIs"])
Next --> |Yes| Check{"Applied?"}
Check --> |No| RunUp["Run up()"]
RunUp --> Mark["Mark applied"]
Mark --> Next
Check --> |Yes| Next
```

**Diagram sources**
- [server.ts:74-113](file://server.ts#L74-L113)

**Section sources**
- [server.ts:74-113](file://server.ts#L74-L113)

### Migration Modules
Each migration module exports an up(db) function that performs schema evolution. Examples include:
- Initial schema creation with tables, constraints, and indexes
- Adding columns and creating new tables for OCR document schemas
- Creating engine runs and field corrections tables with appropriate indexes
- **Updated**: Extending circulation_logs table CHECK constraint to accept 'categorized' action type with proper indexing for performance optimization

Best practices demonstrated:
- Use CREATE TABLE IF NOT EXISTS and ALTER TABLE ADD COLUMN where applicable
- Add constraints (CHECK, UNIQUE, REFERENCES) to enforce data integrity
- Create indexes for query performance
- Seed built-in data using prepared statements
- **Updated**: Handle CHECK constraint modifications through table rebuild when SQLite cannot alter constraints in place

```mermaid
classDiagram
class Migration_001 {
+up(db) void
}
class Migration_002 {
+up(db) void
}
class Migration_003 {
+up(db) void
}
class Migration_004 {
+up(db) void
}
class Migration_005 {
+up(db) void
}
Migration_001 <|-- Migration_002 : "evolution"
Migration_002 <|-- Migration_003 : "adds engine_runs"
Migration_003 <|-- Migration_004 : "adds field_corrections"
Migration_004 <|-- Migration_005 : "extends circulation_logs CHECK constraint"
```

**Diagram sources**
- [001-initial-schema.ts:1-101](file://migrations/001-initial-schema.ts#L1-L101)
- [002-ocr-document-schemas.ts:1-46](file://migrations/002-ocr-document-schemas.ts#L1-L46)
- [003-engine-runs.ts:1-39](file://migrations/003-engine-runs.ts#L1-L39)
- [004-field-corrections.ts:1-32](file://migrations/004-field-corrections.ts#L1-L32)
- [005-circulation-log-actions.ts:1-38](file://migrations/005-circulation-log-actions.ts#L1-L38)

**Section sources**
- [001-initial-schema.ts:1-101](file://migrations/001-initial-schema.ts#L1-L101)
- [002-ocr-document-schemas.ts:1-46](file://migrations/002-ocr-document-schemas.ts#L1-L46)
- [003-engine-runs.ts:1-39](file://migrations/003-engine-runs.ts#L1-L39)
- [004-field-corrections.ts:1-32](file://migrations/004-field-corrections.ts#L1-L32)
- [005-circulation-log-actions.ts:1-38](file://migrations/005-circulation-log-actions.ts#L1-L38)

## Dependency Analysis
- Both CLI and server import migration modules directly by filename and call their up functions.
- The schema_migrations table is the single source of truth for applied versions.
- Migrations are ordered lexicographically by id; ensure new files follow this convention.
- No external migration framework is used; all logic is custom and minimal.

```mermaid
graph LR
CLI["migrate.ts"] --> REG["Migration Registry"]
Srv["server.ts"] --> REG
REG --> M1["001-initial-schema.ts"]
REG --> M2["002-ocr-document-schemas.ts"]
REG --> M3["003-engine-runs.ts"]
REG --> M4["004-field-corrections.ts"]
REG --> M5["005-circulation-log-actions.ts"]
REG --> DB["schema_migrations"]
```

**Diagram sources**
- [migrate.ts:1-45](file://migrate.ts#L1-L45)
- [server.ts:74-113](file://server.ts#L74-L113)

**Section sources**
- [migrate.ts:1-45](file://migrate.ts#L1-L45)
- [server.ts:74-113](file://server.ts#L74-L113)

## Performance Considerations
- WAL journaling is enabled for better concurrency and reduced locking.
- Foreign keys are enforced to maintain referential integrity.
- Indexes are created on frequently queried columns to optimize reads.
- Migrations are wrapped in transactions to avoid partial state and allow atomic rollbacks on failure.
- **Updated**: New migration includes proper indexing on circulation_logs.binder_id for improved query performance.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- Migration not applied: Verify the schema_migrations table contains the expected migration id. If missing, re-run the migration command or restart the server.
- Duplicate migration attempts: The system checks for existing entries before applying; ensure no manual edits to schema_migrations occurred.
- Data integrity errors: Constraints such as CHECK and FOREIGN KEY will fail fast; inspect the error message and adjust migration SQL accordingly.
- Environment-specific paths: Confirm DB_PATH is set correctly when running outside the default data directory.
- **Updated**: CHECK constraint modifications require table rebuild; ensure sufficient disk space and test migrations on staging first.

Operational tips:
- Always test migrations against a copy of production data.
- Keep migrations small and focused on a single change.
- Avoid destructive operations without backups.
- Use prepared statements for seeding data to prevent injection and improve performance.
- **Updated**: When modifying CHECK constraints, plan for table rebuild operations and potential downtime.

**Section sources**
- [migrate.ts:1-45](file://migrate.ts#L1-L45)
- [server.ts:74-113](file://server.ts#L74-L113)

## Conclusion
The migration system is intentionally simple and explicit: a registry of migration modules, a schema_migrations table for version tracking, and transactional execution from both CLI and server startup. This design ensures predictable, auditable schema evolution while keeping operational overhead low. Follow the guidelines below to maintain consistency and safety across environments.

[No sources needed since this section summarizes without analyzing specific files]

## Appendices

### How to Create a New Migration
- Create a new file under the migrations directory following the naming convention: NNN-description.ts (e.g., 005-add-indexes.ts).
- Export an up(db) function that contains the SQL to evolve the schema.
- Register the migration in both:
  - migrate.ts migration list
  - server.ts migration iteration
- Ensure the migration is idempotent where possible (use IF NOT EXISTS, conditional updates, etc.).
- Test locally by running the migration command and verifying the schema_migrations table includes the new id.

**Section sources**
- [migrate.ts:28-40](file://migrate.ts#L28-L40)
- [server.ts:102-113](file://server.ts#L102-L113)

### Handling Schema Evolution Safely
- Prefer additive changes: add columns, create new tables, and add indexes.
- Avoid dropping or renaming columns in early migrations; deprecate fields gradually.
- Use CHECK constraints to validate data at insert/update time.
- Seed reference data using prepared statements to ensure consistency.
- Validate downstream code compatibility before applying breaking changes.
- **Updated**: When modifying CHECK constraints, use table rebuild pattern as demonstrated in migration 005 to handle SQLite limitations.

**Section sources**
- [002-ocr-document-schemas.ts:12-45](file://migrations/002-ocr-document-schemas.ts#L12-L45)
- [003-engine-runs.ts:11-38](file://migrations/003-engine-runs.ts#L11-L38)
- [004-field-corrections.ts:12-31](file://migrations/004-field-corrections.ts#L12-L31)
- [005-circulation-log-actions.ts:9-37](file://migrations/005-circulation-log-actions.ts#L9-L37)

### Rollback Scenarios
- There is no automatic rollback mechanism in place.
- To revert, create a forward-only migration that undoes the previous change (e.g., drop index, remove column, delete seed rows).
- Before attempting any revert:
  - Back up the database
  - Test the revert migration on a staging copy
  - Verify application behavior after revert
- Document the revert steps and communicate with stakeholders.
- **Updated**: For CHECK constraint modifications, create a migration that recreates the table with the original constraint values.

[No sources needed since this section provides general guidance]

### Deployment Procedures
- Local development:
  - Install dependencies
  - Run migrations via the provided script
  - Start the development server
- Production:
  - Ensure DB_PATH points to the correct persistent volume
  - Run migrations before starting the server
  - Monitor logs for migration completion messages
  - Validate schema_migrations reflects expected versions
- **Updated**: For migrations involving table rebuilds (like 005), schedule maintenance windows and monitor disk usage during deployment.

**Section sources**
- [package.json:6-15](file://package.json#L6-L15)
- [migrate.ts:11-18](file://migrate.ts#L11-L18)
- [server.ts:59-76](file://server.ts#L59-L76)

### Best Practices for Writing Safe Migrations
- Keep migrations small and focused
- Use transactions to ensure atomicity
- Enforce constraints to protect data integrity
- Avoid long-running DDL on large tables during peak hours
- Test migrations against realistic datasets
- Log meaningful messages for observability
- **Updated**: When modifying CHECK constraints, use table rebuild pattern and include proper indexing for performance optimization

[No sources needed since this section provides general guidance]

### Testing Schema Changes
- Create a temporary database file for tests
- Apply migrations and assert expected tables, columns, and indexes exist
- Insert sample data and verify constraints and queries behave as expected
- Simulate upgrades by applying subsequent migrations in sequence
- Include negative cases to confirm validation and error handling
- **Updated**: Test CHECK constraint modifications thoroughly, especially for table rebuild scenarios

[No sources needed since this section provides general guidance]