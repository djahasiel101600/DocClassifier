# API Endpoints Reference

<cite>
**Referenced Files in This Document**
- [server.ts](file://server.ts)
- [src/lib/api.ts](file://src/lib/api.ts)
- [src/types.ts](file://src/types.ts)
- [migrations/001-initial-schema.ts](file://migrations/001-initial-schema.ts)
- [migrations/002-ocr-document-schemas.ts](file://migrations/002-ocr-document-schemas.ts)
- [migrations/003-engine-runs.ts](file://migrations/003-engine-runs.ts)
- [migrations/004-field-corrections.ts](file://migrations/004-field-corrections.ts)
- [engine/api.py](file://engine/api.py)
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
This document provides comprehensive API documentation for the Express.js backend server that powers binder management, OCR processing, training operations, and system administration. It covers HTTP methods, URL patterns, request/response schemas, authentication requirements, error handling, and production security considerations. The OCR_TRAINING_TOKEN mechanism using the x-training-token header is documented for protected endpoints.

## Project Structure
The backend is a single-file Express application with SQLite persistence and migrations. It proxies OCR work to an internal Python engine via HTTP. The frontend client library defines typed requests and responses used by the UI.

```mermaid
graph TB
Client["Client App"] --> Express["Express Server<br/>server.ts"]
Express --> DB["SQLite Database"]
Express --> Engine["OCR Engine API<br/>engine/api.py"]
Express --> FS["Filesystem<br/>covers, dataset, corrections.jsonl"]
Express --> Migrations["Schema Migrations"]
```

**Diagram sources**
- [server.ts:1-120](file://server.ts#L1-L120)
- [engine/api.py:1-126](file://engine/api.py#L1-L126)

**Section sources**
- [server.ts:1-120](file://server.ts#L1-L120)
- [package.json:1-44](file://package.json#L1-L44)

## Core Components
- Binder registry: CRUD, search, QR lookup, batch commit, circulation, bulk relocate, correction submission.
- OCR pipeline: image ingestion, classification, metadata extraction, confidence scoring, review reasons, field evidence.
- Training operations: schema management, classifier training, lexicon rebuild.
- Administration: locations, categories, audits, circulation logs, reports.
- Authentication: x-training-token required for training-related endpoints.

**Section sources**
- [server.ts:510-956](file://server.ts#L510-L956)
- [server.ts:958-1522](file://server.ts#L958-L1522)
- [server.ts:1524-1807](file://server.ts#L1524-L1807)
- [server.ts:1809-2393](file://server.ts#L1809-L2393)
- [engine/api.py:28-126](file://engine/api.py#L28-L126)

## Architecture Overview
The Express server exposes REST endpoints and delegates OCR tasks to the Python engine. Sensitive training endpoints are guarded by a token header. All data is persisted in SQLite; images are stored on disk and served safely.

```mermaid
sequenceDiagram
participant C as "Client"
participant E as "Express Server"
participant EN as "Engine API"
participant D as "SQLite"
C->>E : POST /api/engine/process {imageBase64, mimeType}
E->>EN : POST /process (multipart + schemas_json)
EN-->>E : JSON result (fields, confidence, lines)
E->>D : INSERT engine_runs
E-->>C : OCR extraction result
```

**Diagram sources**
- [server.ts:764-956](file://server.ts#L764-L956)
- [engine/api.py:59-91](file://engine/api.py#L59-L91)

## Detailed Component Analysis

### OCR Engine Communication
- GET /api/engine/config
  - Purpose: Return configured engine details.
  - Response: engine, device, maxDimension, models, concurrency, timeoutMs.
- POST /api/engine/warmup
  - Purpose: Warm up the OCR engine to avoid cold-start latency.
  - Response: loaded, ms, engine info.
  - Error: 502 if engine returns non-JSON or unreachable.
- GET /api/engine/corpus
  - Purpose: Report corpus size and pending corrections from filesystem.
  - Response: datasetPath, documents, classes, perClass, corrections, correctionsPending.
- POST /api/engine/train
  - Authentication: x-training-token required.
  - Request: none (dataset path derived from server config).
  - Response: training summary including validation metrics.
  - Error: 502/504 on engine failure or timeout.
- POST /api/engine/lexicon
  - Authentication: x-training-token required.
  - Request: none (dataset path derived from server config).
  - Response: words count, added list, previousWords, lexiconPath.
- POST /api/engine/process
  - Request: { imageBase64: string, mimeType: string }
  - Validation: base64 format, allowed MIME types, size limits.
  - Response: title, unitCode, seriesCode, dateCoverage, volumeInfo, suggestedCategoryPrefix, matchedCategoryId, rawCoverText, confidence, confidenceReason, documentType, schemaVersion, typeConfidence, metadata, metadataSchema, reviewReasons, fieldEvidence, fieldScores, lines, engine, engineRunId.
  - Error: 400 for invalid input; 502/504 for engine issues.

```mermaid
flowchart TD
Start(["POST /api/engine/process"]) --> Validate["Validate imageBase64 and mimeType"]
Validate --> Valid{"Valid?"}
Valid --> |No| Err400["Return 400 with error"]
Valid --> |Yes| BuildForm["Build multipart form with file + schemas_json"]
BuildForm --> CallEngine["POST /process to engine"]
CallEngine --> ParseResp["Parse JSON response"]
ParseResp --> Ok{"Engine OK?"}
Ok --> |No| Err502["Return 502 with detail"]
Ok --> |Yes| MapFields["Map fields, metadata, confidence"]
MapFields --> SaveRun["INSERT engine_runs"]
SaveRun --> Resp["Return OCR result"]
```

**Diagram sources**
- [server.ts:764-956](file://server.ts#L764-L956)
- [engine/api.py:59-91](file://engine/api.py#L59-L91)

**Section sources**
- [server.ts:515-593](file://server.ts#L515-L593)
- [server.ts:681-747](file://server.ts#L681-L747)
- [server.ts:764-956](file://server.ts#L764-L956)
- [engine/api.py:28-126](file://engine/api.py#L28-L126)

### Binder Management (CRUD and Operations)
- GET /api/binders
  - Query params: search, status, categoryId, locationId, cabinet, overdueOnly, sortBy, sortDir.
  - Response: array of binders with joined category/location labels and OCR metadata.
- GET /api/binders/by-qr/:token
  - Path param: token (QR token, FV:BND payload, or binder code).
  - Response: { binder, logs[] }.
  - Error: 404 if not found.
- GET /api/binders/:id
  - Path param: numeric id.
  - Response: { binder, logs[] }.
  - Error: 400/404 for invalid/missing id.
- PATCH /api/binders/:id
  - Path param: numeric id.
  - Request: partial update fields (title, unitCode, seriesCode, dateCoverage, volumeInfo, categoryId, homeLocationId, notes, metadata).
  - Metadata validation enforces schema version and field rules.
  - Response: updated binder.
  - Error: 400/404.
- DELETE /api/binders/:id
  - Path param: numeric id.
  - Response: { deleted: true }.
  - Error: 400/404.
- POST /api/binders/check-duplicates
  - Request: { items[] } with tempId, title, dateCoverage, unitCode, seriesCode, volumeInfo.
  - Response: { matches: Record<string, DuplicateMatch[]> }.
  - Error: 400 if too many items.
- POST /api/binders/batch
  - Request: { items[], operatorName? }.
  - Each item supports imageBase64/mimeType, preAssignedBinderCode/preAssignedQrToken, documentType/schemaVersion/metadata.
  - Response: { count, binders[] }.
  - Error: 400 for missing titles or duplicate stickers.
- PATCH /api/binders/:id/correction
  - Path param: numeric id.
  - Request: { corrections: [{ field, correctedValue }] }, operatorName.
  - Supported fields: title, unitCode, seriesCode, dateCoverage, volumeInfo.
  - Behavior: updates binder, records field_corrections, appends to corrections.jsonl.
  - Response: { corrections, binder }.
  - Error: 400/404.
- POST /api/binders/:id/circulate
  - Path param: numeric id.
  - Actions: pulled_out, borrowed, returned, relocated, marked_missing.
  - Request: action, actorName?, department?, dueDate?, targetLocationId?, notes?.
  - Response: updated binder.
  - Error: 400/404 for invalid inputs.
- POST /api/binders/bulk-relocate
  - Request: { binderIds[], targetLocationId, actorName?, notes? }.
  - Response: { updatedCount }.
  - Error: 400/404.

```mermaid
classDiagram
class Binder {
+number id
+string binderCode
+string qrToken
+string title
+string unitCode
+string seriesCode
+string dateCoverage
+string volumeInfo
+string documentType
+number schemaVersion
+Record~string,string~ metadata
+OcrMetadataField[] metadataSchema
+string ocrRawText
+string coverImageUrl
+number categoryId
+number locationId
+number homeLocationId
+string status
+string currentBorrower
+string borrowerDept
+string dueDate
+string notes
+string createdAt
+string updatedAt
}
class CirculationLog {
+number id
+number binderId
+string action
+number fromLocationId
+number toLocationId
+string actorName
+string department
+string dueDate
+string notes
+string createdAt
}
Binder "1" --> "many" CirculationLog : "has"
```

**Diagram sources**
- [src/types.ts:34-66](file://src/types.ts#L34-L66)
- [src/types.ts:89-104](file://src/types.ts#L89-L104)

**Section sources**
- [server.ts:958-1125](file://server.ts#L958-L1125)
- [server.ts:1127-1195](file://server.ts#L1127-L1195)
- [server.ts:1234-1522](file://server.ts#L1234-L1522)
- [server.ts:1524-1807](file://server.ts#L1524-L1807)
- [server.ts:1809-1851](file://server.ts#L1809-L1851)

### OCR Schema Management
- GET /api/ocr/schemas
  - Response: { schemas[] } with documentType, schemaVersion, displayName, description, detectionKeywords, fields, builtIn.
- POST /api/ocr/schemas
  - Authentication: x-training-token required.
  - Request: { documentType, displayName, description, detectionKeywords[], fields[] }.
  - Validation: documentType pattern, keyword constraints, field definitions, reserved keys, select options.
  - Response: created schema object.
  - Error: 409 if active schema exists; 400 for invalid input.
- PUT /api/ocr/schemas/:documentType
  - Authentication: x-training-token required.
  - Request: same as POST.
  - Behavior: deactivates current active schema and inserts next version.
  - Response: new active schema.
  - Error: 404 if no active schema; 400 for invalid input.

**Section sources**
- [server.ts:595-679](file://server.ts#L595-L679)
- [migrations/002-ocr-document-schemas.ts:12-46](file://migrations/002-ocr-document-schemas.ts#L12-L46)

### System Administration
- Locations
  - GET /api/locations: list with binder counts.
  - POST /api/locations: create with zone, cabinet, shelf, capacity, description.
  - DELETE /api/locations/:id: delete if no binders reference it.
- Categories
  - GET /api/categories: list with binder counts.
  - POST /api/categories: create with name, codePrefix, keywords, description.
  - PATCH /api/categories/:id: update name, keywords, description.
  - DELETE /api/categories/:id: delete.
- Circulation Logs
  - GET /api/circulation?action?: global log filtered by action.
- Audits
  - GET /api/audits: list audits.
  - POST /api/audits: create audit with optional location or cabinet filter.
  - GET /api/audits/:id: audit detail with items.
  - POST /api/audits/:id/scan: scan binder by id or QR token and mark result.
  - POST /api/audits/:id/complete: finalize audit and update counts.
- Reports
  - GET /api/reports: totals, byCategory, byCabinet, recentMovements.

**Section sources**
- [server.ts:1853-1928](file://server.ts#L1853-L1928)
- [server.ts:1930-2025](file://server.ts#L1930-L2025)
- [server.ts:2027-2067](file://server.ts#L2027-L2067)
- [server.ts:2069-2307](file://server.ts#L2069-L2307)
- [server.ts:2309-2393](file://server.ts#L2309-L2393)

### Stickers and Cover Images
- GET /api/stickers/reserved
  - Response: availableCount, usedCount, stickers[].
- POST /api/stickers/reserve
  - Request: { count } (1–250).
  - Response: { count, stickers[] }.
- GET /api/covers/:filename
  - Serves stored cover images safely with basename validation and path checks.

**Section sources**
- [server.ts:1127-1195](file://server.ts#L1127-L1195)
- [server.ts:749-762](file://server.ts#L749-L762)

### OCR_TRAINING_TOKEN Authentication
Protected endpoints require the x-training-token header. If not configured, these endpoints return 503. If provided but invalid, they return 403.

- Protected endpoints:
  - POST /api/ocr/schemas
  - PUT /api/ocr/schemas/:documentType
  - POST /api/engine/train
  - POST /api/engine/lexicon

```mermaid
flowchart TD
A["Request to protected endpoint"] --> B{"x-training-token present?"}
B --> |No| C["Return 503 disabled"]
B --> |Yes| D{"Timing-safe equal?"}
D --> |No| E["Return 403 invalid token"]
D --> |Yes| F["Proceed with handler"]
```

**Diagram sources**
- [server.ts:437-451](file://server.ts#L437-L451)

**Section sources**
- [server.ts:437-451](file://server.ts#L437-L451)
- [server.ts:599-679](file://server.ts#L599-L679)
- [server.ts:681-747](file://server.ts#L681-L747)

## Dependency Analysis
- Express routes depend on SQLite queries and filesystem operations.
- OCR endpoints proxy to the Python engine over HTTP with timeouts and JSON parsing.
- Frontend client library mirrors backend endpoints and types.

```mermaid
graph LR
Routes["Express Routes<br/>server.ts"] --> DB["SQLite Queries"]
Routes --> FS["Filesystem"]
Routes --> Engine["HTTP Proxy<br/>engine/api.py"]
ClientLib["Frontend Client<br/>src/lib/api.ts"] --> Routes
```

**Diagram sources**
- [server.ts:1-120](file://server.ts#L1-L120)
- [engine/api.py:1-126](file://engine/api.py#L1-L126)
- [src/lib/api.ts:1-394](file://src/lib/api.ts#L1-L394)

**Section sources**
- [server.ts:1-120](file://server.ts#L1-L120)
- [src/lib/api.ts:1-394](file://src/lib/api.ts#L1-L394)

## Performance Considerations
- Engine request timeout is configurable and bounded between 1000 and 600000 ms. Timeouts return 504 for process and train endpoints.
- Image upload limits:
  - Base64 payload validated against ~8 MB limit.
  - Engine accepts up to 12 MB uploads.
- Concurrency and model settings are environment-driven; default concurrency is conservative to avoid PP-OCR session contention.
- Large payloads are limited at the Express layer (15mb JSON limit).
- Avoid excessive sorting/filtering on large datasets; use pagination in the UI where applicable.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common errors and their meanings:
- 400 Bad Request: Invalid parameters, missing required fields, unsupported values, or validation failures (e.g., invalid metadata, sticker count out of range).
- 403 Forbidden: Missing or invalid x-training-token on protected endpoints.
- 404 Not Found: Resource not found (binders, locations, categories, audits).
- 409 Conflict: Active schema already exists for a document type.
- 502 Bad Gateway: Engine returned non-JSON or failed; also used when the engine is unreachable.
- 503 Service Unavailable: OCR training changes disabled (no token configured) or engine unavailable during warmup.
- 504 Gateway Timeout: Engine did not respond within the configured timeout.

Operational tips:
- Verify ENGINE_URL and OCR_TRAINING_TOKEN environment variables.
- Ensure dataset directory is readable and writable for corrections export.
- Check engine health via /health and warmup before scanning.
- Inspect engine_runs and field_corrections tables for diagnostics.

**Section sources**
- [server.ts:24-32](file://server.ts#L24-L32)
- [server.ts:437-451](file://server.ts#L437-L451)
- [server.ts:527-550](file://server.ts#L527-L550)
- [server.ts:681-747](file://server.ts#L681-L747)
- [server.ts:764-956](file://server.ts#L764-L956)

## Conclusion
The API provides a robust set of endpoints for binder lifecycle management, OCR-based extraction, training operations, and administrative functions. Security is enforced via x-training-token for sensitive training endpoints. Input validation and error handling are consistent across endpoints. For production deployment, configure timeouts, tokens, dataset paths, and enforce network-level rate limiting and TLS termination at the reverse proxy.

[No sources needed since this section summarizes without analyzing specific files]