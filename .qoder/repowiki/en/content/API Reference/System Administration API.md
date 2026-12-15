# System Administration API

<cite>
**Referenced Files in This Document**
- [server.ts](file://server.ts)
- [engine/api.py](file://engine/api.py)
- [src/lib/api.ts](file://src/lib/api.ts)
- [tests/integration/test-api-contract.test.js](file://tests/integration/test-api-contract.test.js)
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
This document describes the system administration and monitoring surface exposed by the server and its OCR extraction engine. It focuses on:
- Health checks for the OCR engine
- Engine configuration retrieval
- Corpus statistics and correction counts
- Maintenance operations such as training, lexicon rebuild, warmup, and schema management
- Dataset information endpoints
- File serving for cover images with security restrictions
- Monitoring queries and administrative access patterns
- Rate limiting considerations

The documentation is derived from the Express server implementation, the FastAPI OCR engine, and the frontend API client used by the application.

## Project Structure
The administration API spans two services:
- An Express server that manages binders, categories, locations, audits, reports, OCR schemas, corpus statistics, and cover image storage.
- A FastAPI OCR engine that provides health, model warmup, image processing, training, and lexicon rebuild endpoints.

```mermaid
graph TB
Client["Admin or Scanner Client"] --> Express["Express Server<br/>server.ts"]
Express --> SQLite[("SQLite Database")]
Express --> Engine["OCR Engine HTTP API<br/>engine/api.py"]
Express --> CoversDir["Cover Image Directory"]
Engine --> Models["OCR Models"]
Engine --> DatasetDir["Dataset Directory"]
```

**Diagram sources**
- [server.ts:510-593](file://server.ts#L510-L593)
- [engine/api.py:28-126](file://engine/api.py#L28-L126)

**Section sources**
- [server.ts:1-120](file://server.ts#L1-L120)
- [engine/api.py:1-40](file://engine/api.py#L1-L40)

## Core Components
- Engine health and configuration
- Corpus statistics and corrections
- OCR schema management
- Cover image processing and storage
- Binder, location, category, audit, and report endpoints
- Sticker reservation and batch intake
- Correction submission and export

Key responsibilities:
- The Express layer validates inputs, enforces token-based authorization for training-related endpoints, proxies requests to the OCR engine, persists results, and serves static cover images safely.
- The OCR engine exposes a narrow HTTP surface for health, warmup, process, train, and lexicon operations.

**Section sources**
- [server.ts:510-593](file://server.ts#L510-L593)
- [server.ts:595-747](file://server.ts#L595-L747)
- [server.ts:750-956](file://server.ts#L750-L956)
- [engine/api.py:28-126](file://engine/api.py#L28-L126)

## Architecture Overview
Administrative clients interact with the Express server. Training-related calls require an `x-training-token` header when configured. The server forwards OCR workloads to the engine, which returns structured extraction results. The server records engine runs, maps metadata fields, and stores cover images under a validated directory.

```mermaid
sequenceDiagram
participant Admin as "Admin Client"
participant Express as "Express Server"
participant Engine as "OCR Engine"
participant DB as "SQLite"
participant FS as "Filesystem"
Admin->>Express : GET /api/engine/config
Express-->>Admin : { engine, device, maxDimension, models, concurrency, timeoutMs }
Admin->>Express : POST /api/engine/train (with x-training-token)
Express->>Engine : POST /train
Engine-->>Express : { documents, classes, validation, artifacts }
Express->>DB : Update field_corrections.exported_at
Express-->>Admin : Training result
Admin->>Express : POST /api/engine/process
Express->>Engine : POST /process (multipart form)
Engine-->>Express : { title, unitCode, seriesCode, confidence, lines, ... }
Express->>DB : INSERT engine_runs
Express->>FS : Save base64 cover if provided
Express-->>Admin : Processed result
```

**Diagram sources**
- [server.ts:515-524](file://server.ts#L515-L524)
- [server.ts:681-722](file://server.ts#L681-L722)
- [server.ts:765-956](file://server.ts#L765-L956)
- [engine/api.py:93-113](file://engine/api.py#L93-L113)

## Detailed Component Analysis

### Health Check Endpoints
- Engine health probe
  - Method: GET
  - Path: `/health`
  - Purpose: Reports engine status, version, device, maximum dimension, dataset path, and models path.
  - Response fields include service name, status, engine info, and paths.
- Engine configuration proxy
  - Method: GET
  - Path: `/api/engine/config`
  - Purpose: Returns configured OCR engine identity, device, max dimension, model names, concurrency, and timeout.
  - Used by scanners before model loading so UI can render configuration immediately.

Example usage:
- Retrieve engine configuration: `GET /api/engine/config`
- Probe engine health directly: `GET <ENGINE_URL>/health`

Security and availability:
- Health does not require authentication.
- Configuration is read from environment variables at startup; it does not probe the engine.

**Section sources**
- [engine/api.py:28-40](file://engine/api.py#L28-L40)
- [server.ts:515-524](file://server.ts#L515-L524)

### System Configuration Retrieval
- Engine config endpoint
  - Method: GET
  - Path: `/api/engine/config`
  - Response includes:
    - `engine`: engine family
    - `device`: CPU or GPU device
    - `maxDimension`: maximum image dimension
    - `models`: detection and recognition model names
    - `concurrency`: number of concurrent engine tasks
    - `timeoutMs`: request timeout in milliseconds

Access pattern:
- Call early during scanner initialization to populate UI headers and timeouts.

**Section sources**
- [server.ts:515-524](file://server.ts#L515-L524)
- [src/lib/api.ts:97-107](file://src/lib/api.ts#L97-L107)

### Corpus Statistics and Correction Counts
- Endpoint
  - Method: GET
  - Path: `/api/engine/corpus`
- Behavior:
  - Scans the dataset directory for class folders containing `.txt` files.
  - Counts total documents and per-class counts.
  - Reads the corrections file and counts total corrections and pending corrections.
  - Returns dataset path, document count, class count, per-class map, and correction metrics.

Example query:
- `GET /api/engine/corpus`

Notes:
- If the dataset directory is unreadable, the endpoint returns an empty corpus without failing.
- Corrections are counted line-by-line; malformed lines still increment pending counts.

**Section sources**
- [server.ts:554-593](file://server.ts#L554-L593)
- [src/lib/api.ts:105-107](file://src/lib/api.ts#L105-L107)

### OCR Schema Management
- List active schemas
  - Method: GET
  - Path: `/api/ocr/schemas`
  - Response: `{ schemas: [...] }`
- Create schema
  - Method: POST
  - Path: `/api/ocr/schemas`
  - Authorization: Requires `x-training-token` header when configured.
  - Validation: Enforces document type format, display name length, description length, keyword limits, reserved keys, field key rules, label constraints, supported types, required flags, help text length, options for select fields, and uniqueness of field keys.
  - Response: Created schema with version 1 and built-in flag.
- Update schema
  - Method: PUT
  - Path: `/api/ocr/schemas/:documentType`
  - Authorization: Requires `x-training-token`.
  - Behavior: Deactivates current active schema and inserts next version.

Example usage:
- Retrieve schemas: `GET /api/ocr/schemas`
- Create custom schema: `POST /api/ocr/schemas` with `x-training-token`
- Update schema: `PUT /api/ocr/schemas/PROCUREMENT_AWARD` with `x-training-token`

Error handling:
- Unauthorized or missing token returns 403 when configured.
- Invalid input returns 400 with descriptive errors.
- Duplicate active schema returns 409.

**Section sources**
- [server.ts:595-679](file://server.ts#L595-L679)
- [server.ts:437-451](file://server.ts#L437-L451)
- [tests/integration/test-api-contract.test.js:52-147](file://tests/integration/test-api-contract.test.js#L52-L147)

### Maintenance Operations
- Warmup
  - Method: POST
  - Path: `/api/engine/warmup`
  - Purpose: Loads OCR models once to avoid cold-start latency.
  - Response: Loaded flag, elapsed milliseconds, and engine info.
- Train classifier
  - Method: POST
  - Path: `/api/engine/train`
  - Authorization: Requires `x-training-token`.
  - Behavior: Proxies to engine training, updates exported-at timestamps for pending corrections, and returns training result.
- Rebuild lexicon
  - Method: POST
  - Path: `/api/engine/lexicon`
  - Authorization: Requires `x-training-token`.
  - Behavior: Rebuilds vocabulary from corrections and writes updated lexicon.

Example usage:
- Warmup: `POST /api/engine/warmup`
- Train: `POST /api/engine/train` with `x-training-token`
- Lexicon: `POST /api/engine/lexicon` with `x-training-token`

Timeout behavior:
- Long-running operations use the configured engine timeout. Timeouts return 504 for training and process flows.

**Section sources**
- [server.ts:527-550](file://server.ts#L527-L550)
- [server.ts:681-747](file://server.ts#L681-L747)
- [engine/api.py:43-56](file://engine/api.py#L43-L56)
- [engine/api.py:93-113](file://engine/api.py#L93-L113)

### Cover Image Processing and Storage
- Process cover page
  - Method: POST
  - Path: `/api/engine/process`
  - Request body:
    - `imageBase64`: Base64-encoded image data
    - `mimeType`: Allowed MIME types are JPEG, PNG, and WebP
  - Behavior:
    - Validates MIME type and Base64 payload size.
    - Forwards multipart form to the OCR engine along with active schemas.
    - Records engine run details including confidence, rotation, timing, and extracted lines.
    - Saves cover image to a secure directory if included in batch commit.
  - Response: Extracted fields, suggested category prefix, matched category ID, confidence, review reasons, field evidence, scores, lines, engine info, and engine run ID.

- Save cover image securely
  - Internal function used by batch commit and cover upload flows.
  - Restrictions:
    - Only JPEG, PNG, and WebP formats accepted.
    - Maximum 8 MB.
    - Filename sanitized and resolved within the covers directory.
    - Path traversal prevented by validating resolved path starts with the covers directory.

- Serve cover image
  - Method: GET
  - Path: `/api/covers/:filename`
  - Security:
    - Filename is basename-only and must match a safe character set.
    - Resolved path must be inside the covers directory.
    - Missing images return 404.

Example usage:
- Process cover: `POST /api/engine/process` with `imageBase64` and `mimeType`
- Serve cover: `GET /api/covers/<safe-filename>`

Validation flow:

```mermaid
flowchart TD
Start(["Process Cover Entry"]) --> ValidateMime["Validate MIME Type"]
ValidateMime --> ValidMime{"Allowed?"}
ValidMime --> |No| ErrorMime["Return 400 Unsupported Format"]
ValidMime --> |Yes| DecodeBase64["Decode Base64 Payload"]
DecodeBase64 --> SizeCheck{"Size Within Limits?"}
SizeCheck --> |No| ErrorSize["Return 400 Too Large or Invalid"]
SizeCheck --> |Yes| ForwardToEngine["Forward Multipart Form to Engine"]
ForwardToEngine --> EngineResponse{"Engine OK?"}
EngineResponse --> |No| ErrorEngine["Return 502 or 504 With Detail"]
EngineResponse --> |Yes| RecordRun["Record Engine Run"]
RecordRun --> SaveCover{"Cover Provided?"}
SaveCover --> |Yes| SaveSecure["Save Under Covers Directory"]
SaveSecure --> ReturnResult["Return Processed Result"]
SaveCover --> |No| ReturnResult
```

**Diagram sources**
- [server.ts:765-956](file://server.ts#L765-L956)
- [server.ts:156-179](file://server.ts#L156-L179)
- [server.ts:750-762](file://server.ts#L750-L762)

**Section sources**
- [server.ts:750-762](file://server.ts#L750-L762)
- [server.ts:765-956](file://server.ts#L765-L956)
- [server.ts:156-179](file://server.ts#L156-L179)

### Dataset Information and Binder Queries
- List binders
  - Method: GET
  - Path: `/api/binders`
  - Query parameters:
    - `search`, `status`, `categoryId`, `locationId`, `cabinet`, `overdueOnly`, `sortBy`, `sortDir`
  - Behavior:
    - Applies filters and sorting.
    - Joins categories and locations.
    - Returns mapped binder rows.

- Lookup by QR token or binder code
  - Method: GET
  - Path: `/api/binders/by-qr/:token`
  - Behavior:
    - Normalizes FV:BND payloads.
    - Looks up by QR token or binder code.
    - Returns binder and circulation logs.

- Single binder detail
  - Method: GET
  - Path: `/api/binders/:id`
  - Behavior:
    - Returns binder row and recent circulation timeline.

Example queries:
- Search binders: `GET /api/binders?search=report&status=available&sortBy=title&sortDir=asc`
- Lookup by QR: `GET /api/binders/by-qr/FV:BND:ABC123:TOKENXYZ`
- Detail: `GET /api/binders/42`

**Section sources**
- [server.ts:959-1034](file://server.ts#L959-L1034)
- [server.ts:1037-1083](file://server.ts#L1037-L1083)
- [server.ts:1086-1125](file://server.ts#L1086-L1125)

### Correction Counts and Field Corrections
- Submit field correction
  - Method: PATCH
  - Path: `/api/binders/:id/correction`
  - Request body:
    - `corrections`: Array of `{ field, correctedValue }`
    - `operatorName`: Optional operator identifier
  - Behavior:
    - Validates allowed correction fields and values.
    - Updates binder fields atomically.
    - Appends correction records to the corrections file for training.
    - Returns number of accepted corrections and updated binder.

- Corpus statistics reflect corrections
  - Endpoint: `GET /api/engine/corpus`
  - Returns total corrections and pending corrections based on the corrections file.

Example usage:
- Submit correction: `PATCH /api/binders/42/correction` with corrections array
- Check pending: `GET /api/engine/corpus`

**Section sources**
- [server.ts:1584-1691](file://server.ts#L1584-L1691)
- [server.ts:554-593](file://server.ts#L554-L593)
- [tests/integration/test-api-contract.test.js:223-243](file://tests/integration/test-api-contract.test.js#L223-L243)

### System Performance Metrics and Reports
- Reports summary
  - Method: GET
  - Path: `/api/reports`
  - Response includes:
    - Totals: total binders, available, borrowed, relocated, missing, overdue
    - Total locations and categories
    - By-category distribution
    - By-cabinet distribution with capacity and shelf counts
    - Recent movements limited to last 15 entries

- Circulation log
  - Method: GET
  - Path: `/api/circulation`
  - Optional filter: `action`
  - Returns recent movements with location labels and actor information.

Example usage:
- Get inventory summary: `GET /api/reports`
- Filter circulation log: `GET /api/circulation?action=borrowed`

**Section sources**
- [server.ts:2310-2393](file://server.ts#L2310-L2393)
- [server.ts:2028-2067](file://server.ts#L2028-L2067)

### Administrative Tools and Access Patterns
- Token-based authorization
  - Required for:
    - Creating or updating OCR schemas
    - Training the classifier
    - Rebuilding the lexicon
  - Header: `x-training-token`
  - Behavior:
    - If token is not configured, training endpoints return 503.
    - If token is present but invalid, endpoints return 403.

- Batch duplicate check
  - Method: POST
  - Path: `/api/binders/check-duplicates`
  - Request body:
    - `items`: Array of staged items with title, date coverage, unit code, series code, volume info
  - Behavior:
    - Compares against existing registry and intra-batch items.
    - Returns matches with reasons and context.

- Batch commit
  - Method: POST
  - Path: `/api/binders/batch`
  - Request body:
    - `items`: Array of binder items with optional image, metadata, and pre-assigned codes
  - Behavior:
    - Validates metadata against schema.
    - Saves cover images securely.
    - Creates binders and logs indexed actions.

- Reserved stickers
  - List: `GET /api/stickers/reserved`
  - Reserve: `POST /api/stickers/reserve` with `count` between 1 and 250

- Locations and Categories CRUD
  - Locations: `GET`, `POST`, `DELETE`
  - Categories: `GET`, `POST`, `PATCH`, `DELETE`

- Audits
  - List: `GET /api/audits`
  - Create: `POST /api/audits`
  - Detail: `GET /api/audits/:id`
  - Scan item: `POST /api/audits/:id/scan`
  - Complete: `POST /api/audits/:id/complete`

**Section sources**
- [server.ts:437-451](file://server.ts#L437-L451)
- [server.ts:1235-1403](file://server.ts#L1235-L1403)
- [server.ts:1406-1522](file://server.ts#L1406-L1522)
- [server.ts:1128-1195](file://server.ts#L1128-L1195)
- [server.ts:1854-1928](file://server.ts#L1854-L1928)
- [server.ts:1930-2025](file://server.ts#L1930-L2025)
- [server.ts:2070-2307](file://server.ts#L2070-L2307)

## Dependency Analysis
The administration API depends on:
- Environment variables for engine URL, timeouts, dataset path, database path, and training token.
- SQLite for persistence of binders, locations, categories, audits, circulation logs, engine runs, and field corrections.
- Filesystem for dataset scanning, corrections export, and cover image storage.
- External OCR engine for image processing, training, and lexicon rebuild.

```mermaid
graph LR
Env["Environment Variables"] --> Server["Express Server"]
Server --> DB[("SQLite")]
Server --> FS["Filesystem"]
Server --> Engine["OCR Engine"]
Engine --> Models["Models"]
Engine --> Dataset["Dataset Directory"]
```

**Diagram sources**
- [server.ts:17-64](file://server.ts#L17-L64)
- [server.ts:74-113](file://server.ts#L74-L113)
- [engine/api.py:116-126](file://engine/api.py#L116-L126)

**Section sources**
- [server.ts:17-64](file://server.ts#L17-L64)
- [engine/api.py:116-126](file://engine/api.py#L116-L126)

## Performance Considerations
- Engine timeout
  - Configurable via `ENGINE_REQUEST_TIMEOUT_MS`.
  - Defaults to 120 seconds, capped at 600 seconds.
  - Timeouts return 504 for long-running operations.
- Concurrency
  - `ENGINE_CONCURRENCY` controls how many covers the engine processes concurrently.
  - Default is 1 due to non-thread-safe PP-OCR session constraints.
- Image size limits
  - Cover processing accepts up to approximately 8 MB after Base64 decoding.
  - Engine upload limit is 12 MB.
- Dataset scanning
  - Corpus statistics scan directories on demand; keep dataset small or partitioned to avoid slow responses.
- Database queries
  - Binder list supports filtering and sorting; ensure appropriate indexes if datasets grow large.
- Cover image storage
  - Filenames are randomized UUIDs; path validation prevents traversal.

Recommendations:
- Use warmup before peak scanning periods.
- Monitor `correctionsPending` to ensure corrections are exported after training.
- Limit batch sizes for duplicate checks and batch commits.
- Configure timeouts appropriate for your OCR hardware.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- Training endpoints disabled
  - Symptom: 503 with message indicating training changes are disabled.
  - Resolution: Set `OCR_TRAINING_TOKEN` environment variable.
- Unauthorized training requests
  - Symptom: 403 with error about valid training token.
  - Resolution: Include correct `x-training-token` header.
- Engine unreachable
  - Symptom: 502 with message about reaching the engine.
  - Resolution: Verify `ENGINE_URL` and network connectivity.
- Timeout errors
  - Symptom: 504 with message about response time.
  - Resolution: Increase `ENGINE_REQUEST_TIMEOUT_MS` or optimize OCR workload.
- Invalid cover image
  - Symptom: 400 with unsupported format or too large.
  - Resolution: Use JPEG, PNG, or WebP and ensure size under 8 MB.
- Cover image not found
  - Symptom: 404 for `/api/covers/:filename`.
  - Resolution: Ensure filename exists and is served from the covers directory.
- Corpus empty despite corrections
  - Symptom: `correctionsPending` remains high.
  - Resolution: Run training to mark corrections as exported.

**Section sources**
- [server.ts:437-451](file://server.ts#L437-L451)
- [server.ts:527-550](file://server.ts#L527-L550)
- [server.ts:750-762](file://server.ts#L750-L762)
- [server.ts:765-956](file://server.ts#L765-L956)
- [server.ts:554-593](file://server.ts#L554-L593)

## Conclusion
The System Administration API provides a comprehensive surface for monitoring, configuration, maintenance, and dataset management. Health and configuration endpoints enable operational visibility. Corpus statistics and correction counts support continuous improvement through training. Secure cover image handling protects stored assets while enabling retrieval. Token-based authorization restricts sensitive maintenance operations. Administrators should monitor timeouts, concurrency, dataset size, and correction export status to maintain reliable performance.

[No sources needed since this section summarizes without analyzing specific files]