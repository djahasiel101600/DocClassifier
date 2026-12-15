# Correction Collection and Management

<cite>
**Referenced Files in This Document**
- [004-field-corrections.ts](file://migrations/004-field-corrections.ts)
- [server.ts](file://server.ts)
- [api.ts](file://src/lib/api.ts)
- [schema.py](file://engine/schema.py)
- [confidence.py](file://engine/confidence.py)
- [extract.py](file://engine/extract.py)
- [test-api-contract.test.js](file://tests/integration/test-api-contract.test.js)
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
This document explains the correction collection system that captures clerk corrections to OCR-extracted fields, stores them for audit and training, and integrates with the API endpoints used by the scanner UI. It covers the database schema, field corrections table structure, correction metadata tracking, validation rules, workflow from OCR through clerk review to storage, data formats, versioning, audit trails, and data integrity measures.

## Project Structure
The correction flow spans several layers:
- Engine layer performs OCR extraction and returns structured results with confidence and evidence.
- Server layer exposes REST endpoints, validates inputs, persists corrections, and writes a JSONL export consumed by the engine’s training pipeline.
- Database migrations define the persistent schema for field corrections.
- Frontend client library provides typed helpers to submit corrections.

```mermaid
graph TB
subgraph "Engine"
EAPI["FastAPI /process"]
ESCHEMA["Pydantic response schema"]
ECONF["Confidence scoring"]
EEXT["Field extraction"]
end
subgraph "Server"
SPROC["POST /api/engine/process"]
SCORR["PATCH /api/binders/:id/correction"]
SCORP["GET /api/engine/corpus"]
STRAIN["POST /api/engine/train"]
DB[("SQLite")]
CORF["dataset/corrections.jsonl"]
end
subgraph "Frontend"
FAPI["Client API helpers"]
end
FAPI --> SPROC
FAPI --> SCORR
FAPI --> SCORP
FAPI --> STRAIN
SPROC --> EAPI
EAPI --> ESCHEMA
EAPI --> ECONF
EAPI --> EEXT
SCORR --> DB
SCORR --> CORF
SCORP --> CORF
STRAIN --> CORF
```

**Diagram sources**
- [server.ts:764-800](file://server.ts#L764-L800)
- [server.ts:1576-1691](file://server.ts#L1576-L1691)
- [server.ts:552-593](file://server.ts#L552-L593)
- [server.ts:681-722](file://server.ts#L681-L722)
- [api.ts:116-131](file://src/lib/api.ts#L116-L131)
- [schema.py:40-72](file://engine/schema.py#L40-L72)
- [confidence.py:73-106](file://engine/confidence.py#L73-L106)
- [extract.py:130-144](file://engine/extract.py#L130-L144)

**Section sources**
- [server.ts:764-800](file://server.ts#L764-L800)
- [server.ts:1576-1691](file://server.ts#L1576-L1691)
- [server.ts:552-593](file://server.ts#L552-L593)
- [server.ts:681-722](file://server.ts#L681-L722)
- [api.ts:116-131](file://src/lib/api.ts#L116-L131)
- [schema.py:40-72](file://engine/schema.py#L40-L72)
- [confidence.py:73-106](file://engine/confidence.py#L73-L106)
- [extract.py:130-144](file://engine/extract.py#L130-L144)

## Core Components
- Field corrections table: Stores each clerk correction with context linking to the binder, engine run, document type, original value, corrected value, raw transcript, operator name, and export status.
- Correction submission endpoint: Validates input, maps frontend field names to database columns, records corrections, updates the binder, and appends a JSONL record for training.
- Corpus summary endpoint: Reads the JSONL file to report total corrections and pending exports.
- Training endpoint: Invokes the engine to train on the dataset directory including corrections and marks exported corrections.
- Client API helper: Provides a strongly-typed method to submit field corrections.

Key responsibilities:
- Validation: Enforce allowed fields, lengths, counts, and types.
- Persistence: Use SQLite transactions to ensure atomicity between correction rows and binder updates.
- Export: Append JSONL records immediately so the engine can consume them without a separate export step.
- Auditability: Capture operator name, timestamps, raw text, and engine run linkage.

**Section sources**
- [004-field-corrections.ts:12-31](file://migrations/004-field-corrections.ts#L12-L31)
- [server.ts:1576-1691](file://server.ts#L1576-L1691)
- [server.ts:552-593](file://server.ts#L552-L593)
- [server.ts:681-722](file://server.ts#L681-L722)
- [api.ts:116-131](file://src/lib/api.ts#L116-L131)

## Architecture Overview
The correction system is designed as a closed learning loop:
- The OCR engine extracts fields and returns confidence and evidence.
- Clerks review results and submit corrections via a dedicated PATCH endpoint.
- The server validates, persists, and exports corrections to a JSONL file.
- The training endpoint triggers model retraining using the dataset directory containing corrections.
- After training, previously unexported corrections are marked as exported.

```mermaid
sequenceDiagram
participant UI as "Scanner UI"
participant FE as "Client API (api.ts)"
participant SRV as "Express Server"
participant ENG as "Engine FastAPI"
participant DB as "SQLite"
participant FS as "corrections.jsonl"
UI->>FE : extractCoverOcr(imageBase64, mimeType)
FE->>SRV : POST /api/engine/process
SRV->>ENG : POST /process (image + schemas)
ENG-->>SRV : {fields, confidence, lines, engine}
SRV-->>FE : Extraction result
FE-->>UI : Display for review
UI->>FE : submitFieldCorrection(binderId, corrections, operatorName)
FE->>SRV : PATCH /api/binders/ : id/correction
SRV->>DB : Validate binder, map fields, insert corrections
SRV->>FS : Append JSONL records
SRV->>DB : Update binders fields
SRV-->>FE : {corrections, binder}
FE-->>UI : Updated binder view
UI->>FE : trainOcrClassifier(token)
FE->>SRV : POST /api/engine/train
SRV->>ENG : POST /train (datasetPath)
ENG-->>SRV : Training result
SRV->>DB : Mark exported_at = now
SRV-->>FE : Result
FE-->>UI : Corpus updated
```

**Diagram sources**
- [server.ts:764-800](file://server.ts#L764-L800)
- [server.ts:1576-1691](file://server.ts#L1576-L1691)
- [server.ts:681-722](file://server.ts#L681-L722)
- [api.ts:116-131](file://src/lib/api.ts#L116-L131)

## Detailed Component Analysis

### Field Corrections Schema
The field corrections table captures:
- id: Primary key.
- created_at: Timestamp when the correction was recorded.
- binder_id: Foreign key to binders; set to NULL on delete.
- engine_run_id: Optional link to the engine run that produced the raw text.
- document_type: Type of the document (e.g., REPORT_CHECK_ISSUED).
- field: Corrected field name (title, unitCode, seriesCode, dateCoverage, volumeInfo).
- engine_value: Value extracted by the engine.
- corrected_value: Clerk-provided replacement.
- raw_text: Transcript used by the engine (truncated at export time).
- operator_name: Clerk who made the correction.
- exported_at: Set after training to avoid duplicate export.

Indexes:
- idx_field_corrections_pending on exported_at for efficient export queries.
- idx_field_corrections_binder on binder_id for per-binder audits.

```mermaid
erDiagram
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
BINDERS {
integer id PK
text title
text unit_code
text series_code
text date_coverage
text volume_info
text ocr_raw_text
text document_type
integer schema_version
}
ENGINE_RUNS {
integer id PK
text raw_text
}
FIELD_CORRECTIONS ||--o{ BINDERS : "references"
FIELD_CORRECTIONS ||--o{ ENGINE_RUNS : "optional reference"
```

**Diagram sources**
- [004-field-corrections.ts:12-31](file://migrations/004-field-corrections.ts#L12-L31)

**Section sources**
- [004-field-corrections.ts:12-31](file://migrations/004-field-corrections.ts#L12-L31)

### Correction Submission Endpoint
The PATCH endpoint enforces:
- Binder existence check.
- corrections must be an array of 1–10 entries.
- Allowed fields mapped to database columns.
- correctedValue trimmed and capped at 500 characters.
- Skips unchanged values and empty corrected values.
- Captures prior engine_run_id by matching raw_text if present.
- Inserts one row per accepted correction within a transaction.
- Updates binders fields atomically.
- Appends JSONL records to the dataset directory for training.
- Returns count of accepted corrections and updated binder.

Validation constraints:
- Field whitelist enforced via mapping.
- Length limits on operatorName (120), correctedValue (500), rawText (4000 at export).
- Transactional integrity ensures either all corrections are persisted or none.

```mermaid
flowchart TD
Start(["PATCH /api/binders/:id/correction"]) --> ValidateBinder["Validate binder exists"]
ValidateBinder --> |Not found| Return404["Return 404"]
ValidateBinder --> ValidateBody["Validate corrections array (1-10)"]
ValidateBody --> |Invalid| Return400["Return 400"]
ValidateBody --> MapFields["Map field names to DB columns"]
MapFields --> CheckAllowed{"Field allowed?"}
CheckAllowed --> |No| Return400A["Return 400 unsupported field"]
CheckAllowed --> TrimValues["Trim and cap correctedValue (500)"]
TrimValues --> FilterUnchanged{"correctedValue non-empty<br/>and differs from engine_value?"}
FilterUnchanged --> |No| Skip["Skip entry"]
FilterUnchanged --> |Yes| Accept["Accept entry"]
Accept --> FindRun["Find engine_run_id by raw_text"]
FindRun --> InsertRows["Insert field_corrections rows"]
InsertRows --> UpdateBinder["Update binders fields"]
UpdateBinder --> AppendJsonl["Append JSONL records"]
AppendJsonl --> ReturnResult["Return {corrections, binder}"]
Skip --> ReturnResult
```

**Diagram sources**
- [server.ts:1576-1691](file://server.ts#L1576-L1691)

**Section sources**
- [server.ts:1576-1691](file://server.ts#L1576-L1691)

### Corpus Summary Endpoint
The GET endpoint reads the JSONL file to compute:
- Total corrections count.
- Pending corrections count (records without exportedAt).
- Dataset path and class distribution.

It tolerates unreadable directories and malformed lines while counting.

**Section sources**
- [server.ts:552-593](file://server.ts#L552-L593)

### Training Endpoint
The POST endpoint:
- Proxies to the engine’s training endpoint with datasetPath.
- On success, marks all unexported corrections as exported.
- Returns training results or errors.

**Section sources**
- [server.ts:681-722](file://server.ts#L681-L722)

### Client API Helper
The client helper:
- Exposes submitFieldCorrection(binderId, corrections, operatorName).
- Sends PATCH request to /api/binders/:id/correction.
- Returns number of accepted corrections and updated binder.

**Section sources**
- [api.ts:116-131](file://src/lib/api.ts#L116-L131)

### OCR Processing and Confidence
The engine returns:
- Extracted fields and metadata.
- Confidence level and reasons.
- Field scores and evidence.
- Lines and engine info.

Confidence scoring considers line scores, heuristic rules, and uncertain spacing, producing high/medium/low assessments and reasons.

**Section sources**
- [schema.py:40-72](file://engine/schema.py#L40-L72)
- [confidence.py:73-106](file://engine/confidence.py#L73-L106)
- [extract.py:130-144](file://engine/extract.py#L130-L144)

## Dependency Analysis
- The correction submission depends on:
  - Binder row for current values and raw_text.
  - Engine runs table to link corrections to specific runs.
  - Filesystem access to append JSONL records.
  - Database transaction to keep corrections and binder updates consistent.
- The corpus summary depends on reading the JSONL file.
- The training endpoint depends on the engine service and marks corrections exported.

```mermaid
graph LR
SUBMIT["PATCH /api/binders/:id/correction"] --> DB["SQLite: binders, field_corrections, engine_runs"]
SUBMIT --> FS["corrections.jsonl"]
CORPUS["GET /api/engine/corpus"] --> FS
TRAIN["POST /api/engine/train"] --> DB
TRAIN --> ENG["Engine /train"]
```

**Diagram sources**
- [server.ts:1576-1691](file://server.ts#L1576-L1691)
- [server.ts:552-593](file://server.ts#L552-L593)
- [server.ts:681-722](file://server.ts#L681-L722)

**Section sources**
- [server.ts:1576-1691](file://server.ts#L1576-L1691)
- [server.ts:552-593](file://server.ts#L552-L593)
- [server.ts:681-722](file://server.ts#L681-L722)

## Performance Considerations
- Batch corrections: Up to 10 per request to limit payload size and processing overhead.
- Truncation: rawText truncated to 4000 characters in JSONL export to control file growth.
- Indexes: Pending export index accelerates marking exported corrections during training.
- WAL mode: SQLite journal mode set to WAL for better concurrency during corrections and reads.
- File I/O: JSONL appended synchronously; consider buffering for high-throughput scenarios.

## Troubleshooting Guide
Common issues and resolutions:
- Invalid binder ID: Ensure numeric positive ID; server returns 400.
- Binder not found: Ensure binder exists before submitting corrections; server returns 404.
- Unsupported correction field: Only title, unitCode, seriesCode, dateCoverage, volumeInfo are allowed; server returns 400.
- Empty or unchanged correctedValue: Entries are skipped; no correction row created.
- JSONL write failure: Corrections saved to DB but export fails; server returns 500 with error detail.
- Training timeout: Server returns 504 on timeout; otherwise 502 on engine communication errors.

Integration test example:
- Submitting a correction updates the binder and increments corpus counters.
- Unknown fields return 400.

**Section sources**
- [server.ts:1576-1691](file://server.ts#L1576-L1691)
- [server.ts:681-722](file://server.ts#L681-L722)
- [test-api-contract.test.js:221-255](file://tests/integration/test-api-contract.test.js#L221-L255)

## Conclusion
The correction collection system provides a robust, auditable pathway for clerks to correct OCR outputs, ensuring data integrity and enabling continuous model improvement. The design couples immediate persistence with exportable training signals, uses strict validation and transactions, and integrates cleanly with both the engine and the scanner UI. Proper use of indexes, truncation, and configuration options supports reliable performance and maintainability.