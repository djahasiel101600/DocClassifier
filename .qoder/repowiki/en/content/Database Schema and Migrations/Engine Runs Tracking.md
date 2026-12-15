# Engine Runs Tracking

<cite>
**Referenced Files in This Document**
- [server.ts](file://server.ts)
- [003-engine-runs.ts](file://migrations/003-engine-runs.ts)
- [004-field-corrections.ts](file://migrations/004-field-corrections.ts)
- [types.ts](file://src/types.ts)
- [api.ts](file://src/lib/api.ts)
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
This document explains the engine runs tracking system used to monitor OCR processing performance and execution history. It describes how each OCR run is recorded, what metrics are captured, how errors and review signals are stored, and how this data supports debugging, model retraining, operational reporting, and long-term retention planning. The engine runs table acts as both a performance log and the authoritative record of what the OCR engine actually read for a given cover image.

## Project Structure
Engine runs tracking spans three layers:

- Database schema migration that defines the `engine_runs` table and indexes.
- Server-side API handler that records every successful OCR run with rich metadata.
- Frontend types that expose the engine result shape, including the persisted run identifier.

```mermaid
graph TB
subgraph "Server"
S["Express server<br/>OCR process handler"]
DB["SQLite database<br/>engine_runs table"]
end
subgraph "Frontend"
FE["Client types<br/>OcrExtractionResult"]
end
subgraph "Migration"
MIG["Schema migration<br/>engine_runs + indexes"]
end
FE --> S
S --> DB
MIG --> DB
```

**Diagram sources**
- [server.ts:895-944](file://server.ts#L895-L944)
- [003-engine-runs.ts:11-38](file://migrations/003-engine-runs.ts#L11-L38)
- [types.ts:138-162](file://src/types.ts#L138-L162)

**Section sources**
- [003-engine-runs.ts:1-39](file://migrations/003-engine-runs.ts#L1-L39)
- [server.ts:895-944](file://server.ts#L895-L944)
- [types.ts:138-162](file://src/types.ts#L138-L162)

## Core Components
The engine runs tracking system has four core responsibilities:

- Persist one row per OCR engine read with timing, confidence, image dimensions, and full recognition output.
- Record review reasons and field evidence so operators can understand why a cover needs human review.
- Link corrections back to the original engine run when a clerk disputes a field.
- Provide an `engineRunId` in the API response so clients can correlate UI state with the persisted record.

Key implementation points:

- The schema migration creates the `engine_runs` table and indexes on creation time, binder association, and document type.
- The server inserts a run after a successful OCR call and returns the generated run ID.
- Corrections use the raw text from the binder to find the most recent matching engine run, preserving traceability.

**Section sources**
- [003-engine-runs.ts:11-38](file://migrations/003-engine-runs.ts#L11-L38)
- [server.ts:895-944](file://server.ts#L895-L944)
- [server.ts:1628-1691](file://server.ts#L1628-L1691)
- [types.ts:138-162](file://src/types.ts#L138-L162)

## Architecture Overview
The OCR processing flow writes a complete engine run record even though the client receives a capped payload. This design keeps the queue responsive while retaining the full transcript for analysis and retraining.

```mermaid
sequenceDiagram
participant Client as "Scanner or Batch UI"
participant Server as "Express /api/engine/process"
participant Engine as "External OCR Engine"
participant DB as "SQLite engine_runs"
Client->>Server : POST imageBase64 + mimeType
Server->>Engine : POST processed cover + schemas
Engine-->>Server : JSON result with lines, confidence, engine info
Server->>DB : INSERT engine_runs (full lines_json, raw_text, metrics)
DB-->>Server : lastInsertRowid
Server-->>Client : Result + engineRunId
```

**Diagram sources**
- [server.ts:765-956](file://server.ts#L765-L956)
- [003-engine-runs.ts:11-38](file://migrations/003-engine-runs.ts#L11-L38)

## Detailed Component Analysis

### Schema Design
The `engine_runs` table stores one row per OCR read. It captures classification confidence, overall confidence level, page rotation, engine identity, timing, image size, line count, review reasons, field evidence, the full recognized lines, and the raw cover text.

Important fields include:

- Identification and timestamps: `id`, `created_at`.
- Binder linkage: `binder_id` with a nullable foreign key.
- Classification and confidence: `document_type`, `type_confidence`, `confidence`.
- Engine context: `engine_name`, `engine_version`, `engine_device`, `engine_ms`.
- Image context: `image_width`, `image_height`.
- Recognition detail: `line_count`, `lines_json`, `raw_text`.
- Review and evidence: `review_reasons_json`, `field_evidence_json`.

Indexes support common queries by time, binder, and document type.

```mermaid
erDiagram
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
BINDERS {
integer id PK
text title
text ocr_raw_text
}
FIELD_CORRECTIONS {
integer id PK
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
BINDERS ||--o{ ENGINE_RUNS : "may link via binder_id"
BINDERS ||--o{ FIELD_CORRECTIONS : "may link via binder_id"
ENGINE_RUNS ||--o{ FIELD_CORRECTIONS : "may link via engine_run_id"
```

**Diagram sources**
- [003-engine-runs.ts:11-38](file://migrations/003-engine-runs.ts#L11-L38)
- [004-field-corrections.ts:12-31](file://migrations/004-field-corrections.ts#L12-L31)

**Section sources**
- [003-engine-runs.ts:11-38](file://migrations/003-engine-runs.ts#L11-L38)
- [004-field-corrections.ts:12-31](file://migrations/004-field-corrections.ts#L12-L31)

### Processing Pipeline and Run Recording
After validating input and calling the external OCR engine, the server persists a complete engine run before returning the response. The inserted row includes:

- Document type and numeric type confidence.
- Confidence category validated against allowed values.
- Page rotation and engine metadata such as name, version, device, and elapsed milliseconds.
- Image width and height.
- Line count and the full lines array.
- Review reasons and field evidence as JSON.
- Raw cover text used later for correction correlation.

The response includes `engineRunId`, enabling the frontend to associate UI state with the persisted record.

```mermaid
flowchart TD
Start(["POST /api/engine/process"]) --> Validate["Validate image and MIME type"]
Validate --> CallEngine["Call external OCR engine"]
CallEngine --> Parse["Parse engine JSON result"]
Parse --> ValidateConfidence{"Confidence valid?"}
ValidateConfidence --> |No| Error["Return error response"]
ValidateConfidence --> |Yes| InsertRun["INSERT engine_runs with full lines and raw text"]
InsertRun --> Respond["Return result with engineRunId"]
Respond --> End(["Done"])
Error --> End
```

**Diagram sources**
- [server.ts:765-956](file://server.ts#L765-L956)

**Section sources**
- [server.ts:765-956](file://server.ts#L765-L956)

### Correction Correlation and Learning Signal
When a clerk corrects a field, the server finds the most recent engine run whose raw text matches the binder’s OCR raw text. It then records a correction row linking the binder and the engine run, and appends a correction record to the dataset file used by the training pipeline.

Key behaviors:

- Only accepted changes where the corrected value differs from the engine value are recorded.
- The correction links to the binder and the best-matching engine run.
- The correction file is written immediately so the training pipeline can consume it without a separate export step.

```mermaid
sequenceDiagram
participant Operator as "Clerk UI"
participant Server as "PATCH /api/binders/ : id/correction"
participant DB as "SQLite"
participant Dataset as "corrections.jsonl"
Operator->>Server : Submit field corrections
Server->>DB : Find binder and raw OCR text
Server->>DB : SELECT latest engine_runs by raw_text
DB-->>Server : engine_run_id
Server->>DB : INSERT field_corrections
Server->>Dataset : Append correction record
Server-->>Operator : Updated binder + correction count
```

**Diagram sources**
- [server.ts:1584-1691](file://server.ts#L1584-L1691)
- [004-field-corrections.ts:12-31](file://migrations/004-field-corrections.ts#L12-L31)

**Section sources**
- [server.ts:1584-1691](file://server.ts#L1584-L1691)
- [004-field-corrections.ts:12-31](file://migrations/004-field-corrections.ts#L12-L31)

### Frontend Contract and Reporting Types
The frontend types define the shape of OCR results, including engine information, confidence, review reasons, field evidence, recognized lines, and the optional `engineRunId`. These types guide how the UI displays performance and evidence, and they align with the server’s response structure.

Relevant elements:

- `OcrExtractionResult` includes confidence, review reasons, field evidence, lines, engine info, and `engineRunId`.
- `OcrLine` represents recognized text with score, box coordinates, and rotation.
- `OcrEngineInfo` includes name, version, models, device, timing, page rotation, and image dimensions.

**Section sources**
- [types.ts:106-162](file://src/types.ts#L106-L162)
- [types.ts:138-162](file://src/types.ts#L138-L162)

## Dependency Analysis
Engine runs depend on several related components:

- The OCR process handler depends on the external engine and the SQLite database.
- The schema migration defines the table and indexes used by the handler.
- Field corrections depend on engine runs through `engine_run_id` and on binders through `binder_id`.
- The frontend depends on the server response contract, particularly `engineRunId`.

```mermaid
graph LR
Handler["/api/engine/process handler"] --> Migration["engine_runs migration"]
Handler --> DB["SQLite engine_runs"]
Corrections["/api/binders/:id/correction"] --> DB
Corrections --> EngineRuns["engine_runs"]
Frontend["Client types"] --> Handler
```

**Diagram sources**
- [server.ts:895-944](file://server.ts#L895-L944)
- [server.ts:1628-1691](file://server.ts#L1628-L1691)
- [003-engine-runs.ts:11-38](file://migrations/003-engine-runs.ts#L11-L38)
- [004-field-corrections.ts:12-31](file://migrations/004-field-corrections.ts#L12-L31)
- [types.ts:138-162](file://src/types.ts#L138-L162)

**Section sources**
- [server.ts:895-944](file://server.ts#L895-L944)
- [server.ts:1628-1691](file://server.ts#L1628-L1691)
- [003-engine-runs.ts:11-38](file://migrations/003-engine-runs.ts#L11-L38)
- [004-field-corrections.ts:12-31](file://migrations/004-field-corrections.ts#L12-L31)
- [types.ts:138-162](file://src/types.ts#L138-L162)

## Performance Considerations
The engine runs table captures timing and image dimensions, which enable performance analysis across devices, models, and document types. Recommended practices:

- Use `engine_ms` to track latency trends and identify slow configurations.
- Use `image_width` and `image_height` to correlate image size with processing time.
- Use `engine_device` and `engine_version` to compare hardware and model impacts.
- Use `line_count` and `lines_json` to analyze recognition complexity and memory usage.
- Use `created_at` indexes for time-based queries and retention operations.
- Avoid querying `lines_json` or `raw_text` in hot paths; prefer summary columns like `line_count`, `confidence`, and `document_type`.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and how the tracking system helps diagnose them:

- Missing confidence: The server validates confidence and returns an error if the engine omits a usable value. Check the engine response and configuration.
- Timeout failures: The server distinguishes timeout errors and returns actionable messages. Verify engine availability and timeout settings.
- No engine run found for a correction: The correction path searches by raw text. If raw text is empty or changed, the link may be null. Ensure OCR raw text is present before correction.
- Large payloads: The client receives a capped lines list, but the server stores the full lines. Monitor storage growth and consider retention policies for large datasets.

Operational tips:

- Query by `created_at` to inspect recent runs.
- Filter by `document_type` and `confidence` to isolate low-confidence cases.
- Join with `field_corrections` to see which runs produced corrections.
- Use `engine_device` and `engine_version` to compare performance across deployments.

**Section sources**
- [server.ts:865-871](file://server.ts#L865-L871)
- [server.ts:945-955](file://server.ts#L945-L955)
- [server.ts:1628-1691](file://server.ts#L1628-L1691)

## Conclusion
The engine runs tracking system provides a durable, detailed record of every OCR execution. It captures performance metrics, confidence levels, engine context, recognition details, and review signals. This enables debugging, performance optimization, and operational insights. Corrections link back to the originating engine run, creating a learning loop that feeds the training corpus. For long-term health, plan retention policies around `created_at` and consider archiving or summarizing large JSON fields while keeping essential indexes for fast queries.

[No sources needed since this section summarizes without analyzing specific files]