# API Reference

<cite>
**Referenced Files in This Document**
- [server.ts](file://server.ts)
- [engine/api.py](file://engine/api.py)
- [src/lib/api.ts](file://src/lib/api.ts)
- [src/types.ts](file://src/types.ts)
- [migrations/001-initial-schema.ts](file://migrations/001-initial-schema.ts)
- [migrations/002-ocr-document-schemas.ts](file://migrations/002-ocr-document-schemas.ts)
- [README.md](file://README.md)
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
This document provides comprehensive API reference documentation for the DocClassifier system, covering both the main REST API and the OCR engine API. It includes HTTP methods, URL patterns, request/response schemas, authentication requirements, error codes, status responses, and practical examples for common workflows such as binder CRUD operations, OCR processing, training endpoints, and health checks. Integration notes for external systems are included where applicable.

## Project Structure
The application consists of:
- A Node.js Express server that exposes the primary REST API and proxies OCR requests to a Python FastAPI engine.
- A Python FastAPI OCR engine providing image processing, model warmup, training, and lexicon rebuild endpoints.
- TypeScript types defining shared data contracts between the frontend and backend.
- Database migrations that define the SQLite schema used by the server.

```mermaid
graph TB
Client["Client / Scanner"] --> Server["Express Server<br/>REST API"]
Server --> Engine["FastAPI OCR Engine<br/>/health, /warmup, /process, /train, /lexicon"]
Server --> DB[("SQLite")]
Server --> FS["Filesystem<br/>covers, dataset, corrections.jsonl"]
```

**Diagram sources**
- [server.ts:510-524](file://server.ts#L510-L524)
- [engine/api.py:28-126](file://engine/api.py#L28-L126)

**Section sources**
- [server.ts:1-120](file://server.ts#L1-L120)
- [engine/api.py:1-126](file://engine/api.py#L1-L126)
- [src/types.ts:1-281](file://src/types.ts#L1-L281)
- [migrations/001-initial-schema.ts:1-101](file://migrations/001-initial-schema.ts#L1-L101)
- [migrations/002-ocr-document-schemas.ts:1-46](file://migrations/002-ocr-document-schemas.ts#L1-L46)

## Core Components
- Main REST API (Express): Binder management, locations, categories, circulation logs, audits, reports, OCR schemas, engine proxy endpoints, sticker reservation, cover images.
- OCR Engine API (FastAPI): Health probe, warmup, process image, train classifier, rebuild lexicon.
- Data Contracts: Shared TypeScript interfaces for binders, OCR results, engine info, audit items, etc.
- Database Schema: SQLite tables for locations, categories, binders, circulation logs, audits, audit items, reserved stickers, OCR document schemas, plus indexes.

Key responsibilities:
- The Express server validates inputs, enforces business rules, persists state, and proxies OCR workloads to the engine.
- The FastAPI engine performs OCR, classification, and optional training tasks using PaddleOCR models.

**Section sources**
- [server.ts:510-524](file://server.ts#L510-L524)
- [engine/api.py:28-126](file://engine/api.py#L28-L126)
- [src/types.ts:34-162](file://src/types.ts#L34-L162)
- [migrations/001-initial-schema.ts:1-101](file://migrations/001-initial-schema.ts#L1-L101)
- [migrations/002-ocr-document-schemas.ts:1-46](file://migrations/002-ocr-document-schemas.ts#L1-L46)

## Architecture Overview
The system follows a layered architecture:
- Client layer: UI or external integrations call REST endpoints.
- Application layer (Express): Validates payloads, manages persistence, orchestrates OCR via the engine, and returns structured JSON.
- Engine layer (FastAPI): Performs OCR, classification, and training; returns results consumed by the server.
- Storage layer: SQLite database and filesystem for covers and dataset artifacts.

```mermaid
sequenceDiagram
participant C as "Client"
participant S as "Express Server"
participant E as "FastAPI Engine"
participant D as "SQLite"
participant F as "Filesystem"
C->>S : POST /api/engine/process {imageBase64, mimeType}
S->>E : POST /process (multipart file + schemas_json)
E-->>S : OCR result (fields, confidence, metadata)
S->>D : INSERT engine_runs, update binders if staged
S-->>C : OcrExtractionResult
```

**Diagram sources**
- [server.ts:765-956](file://server.ts#L765-L956)
- [engine/api.py:59-91](file://engine/api.py#L59-L91)

## Detailed Component Analysis

### Authentication and Security
- Training endpoints require an explicit token header `x-training-token`. If not configured, these endpoints return 503 with an explanatory error.
- Token validation uses constant-time comparison to prevent timing attacks.

Endpoints requiring `x-training-token`:
- POST /api/ocr/schemas
- PUT /api/ocr/schemas/:documentType
- POST /api/engine/train
- POST /api/engine/lexicon

Error responses:
- 503 when token is not configured on the server.
- 403 when provided token does not match the configured value.

**Section sources**
- [server.ts:437-451](file://server.ts#L437-L451)
- [server.ts:599-634](file://server.ts#L599-L634)
- [server.ts:636-679](file://server.ts#L636-L679)
- [server.ts:681-722](file://server.ts#L681-L722)
- [server.ts:724-747](file://server.ts#L724-L747)

### Engine Configuration and Health
- GET /api/engine/config
  - Returns engine type, device, max dimension, models, concurrency, and timeoutMs.
- GET /api/engine/corpus
  - Returns dataset path, total documents, classes, per-class counts, corrections, and pending corrections.
- GET /api/ocr/schemas
  - Returns active OCR document schemas.

Engine health and warmup are proxied through the server:
- POST /api/engine/warmup
  - Proxies to engine’s /warmup and returns loaded status and ms.

Engine health endpoint directly on the engine:
- GET /health
  - Returns service status, version, engine info, maxDimension, datasetPath, modelsPath.

**Section sources**
- [server.ts:515-524](file://server.ts#L515-L524)
- [server.ts:554-593](file://server.ts#L554-L593)
- [server.ts:595-597](file://server.ts#L595-L597)
- [server.ts:527-550](file://server.ts#L527-L550)
- [engine/api.py:28-40](file://engine/api.py#L28-L40)

### OCR Processing
- POST /api/engine/process
  - Request body: { imageBase64: string, mimeType: string }
  - Supported MIME types: image/jpeg, image/png, image/webp
  - Size limits: ~8 MB base64 payload; engine enforces up to 12 MB upload.
  - Response: OcrExtractionResult including title, unitCode, seriesCode, dateCoverage, volumeInfo, suggestedCategoryPrefix, matchedCategoryId, rawCoverText, confidence, confidenceReason, documentType, schemaVersion, typeConfidence, metadata, metadataSchema, reviewReasons, fieldEvidence, fieldScores, lines, engine, engineRunId.
  - Error handling:
    - 400 for invalid or unsupported input.
    - 502 for non-JSON engine response or invalid engine output.
    - 504 for timeouts.

Engine-side processing:
- POST /process (FastAPI)
  - Accepts multipart form with file and optional schemas_json.
  - Validates file suffix and size.
  - Returns OCR result or raises HTTPException with appropriate status codes (400, 413, 415, 422, 503).

```mermaid
flowchart TD
Start(["POST /api/engine/process"]) --> Validate["Validate imageBase64 and mimeType"]
Validate --> Valid{"Valid?"}
Valid --> |No| Err400["Return 400 error"]
Valid --> |Yes| BuildForm["Build FormData with file and schemas_json"]
BuildForm --> CallEngine["POST /process to engine"]
CallEngine --> ParseResp["Parse JSON response"]
ParseResp --> Ok{"Engine OK?"}
Ok --> |No| Err502["Return 502 with detail"]
Ok --> |Yes| MapFields["Map fields, metadata, evidence"]
MapFields --> SaveRun["INSERT engine_runs"]
SaveRun --> ReturnResult["Return OcrExtractionResult"]
```

**Diagram sources**
- [server.ts:765-956](file://server.ts#L765-L956)
- [engine/api.py:59-91](file://engine/api.py#L59-L91)

**Section sources**
- [server.ts:765-956](file://server.ts#L765-L956)
- [engine/api.py:59-91](file://engine/api.py#L59-L91)

### Binder Management
- GET /api/binders
  - Query parameters: search, status, categoryId, locationId, cabinet, overdueOnly, sortBy, sortDir.
  - Returns array of Binder objects.
- GET /api/binders/:id
  - Returns { binder, logs }.
- GET /api/binders/by-qr/:token
  - Supports QR token or Binder Code lookup; returns { binder, logs }.
- PATCH /api/binders/:id
  - Updates binder metadata fields; validates custom metadata against schema.
- DELETE /api/binders/:id
  - Deletes binder; returns { deleted: true }.
- POST /api/binders/check-duplicates
  - Batch duplicate detection against registry and intra-batch items.
  - Request: { items: Array<{ tempId, title, dateCoverage, unitCode, seriesCode, volumeInfo }> }
  - Response: { matches: Record<string, DuplicateMatch[]> }
- POST /api/binders/batch
  - Batch commit of indexed binders; supports pre-assigned codes/tokens and optional metadata.
  - Request: { items: Array<...>, operatorName: string }
  - Response: { count: number, binders: Binder[] }
- PATCH /api/binders/:id/correction
  - Submits clerk corrections; updates binder and writes correction records to dataset.
  - Request: { corrections: Array<{ field, correctedValue }>, operatorName: string }
  - Response: { corrections: number, binder: Binder }
- POST /api/binders/:id/circulate
  - Circulation actions: pulled_out, borrowed, returned, relocated, marked_missing.
  - Request: { action, actorName?, department?, dueDate?, targetLocationId?, notes? }
  - Response: Binder object.
- POST /api/binders/bulk-relocate
  - Bulk relocate multiple binders to a target location.
  - Request: { binderIds: number[], targetLocationId: number, actorName?: string, notes?: string }
  - Response: { updatedCount: number }

Binder status values: available, borrowed, relocated, missing.
Circulation log actions include indexed, pulled_out, borrowed, returned, relocated, audited, marked_missing.

**Section sources**
- [server.ts:959-1034](file://server.ts#L959-L1034)
- [server.ts:1037-1083](file://server.ts#L1037-L1083)
- [server.ts:1086-1125](file://server.ts#L1086-L1125)
- [server.ts:1525-1571](file://server.ts#L1525-L1571)
- [server.ts:1694-1706](file://server.ts#L1694-L1706)
- [server.ts:1235-1403](file://server.ts#L1235-L1403)
- [server.ts:1406-1522](file://server.ts#L1406-L1522)
- [server.ts:1584-1691](file://server.ts#L1584-L1691)
- [server.ts:1709-1807](file://server.ts#L1709-L1807)
- [server.ts:1810-1851](file://server.ts#L1810-L1851)

### OCR Document Schemas
- GET /api/ocr/schemas
  - Returns active schemas.
- POST /api/ocr/schemas
  - Requires x-training-token.
  - Creates a new schema with documentType, displayName, description, detectionKeywords, fields.
  - Validation rules enforce key formats, labels, types, required flags, options, and built-in constraints.
  - Response: 201 with mapped schema.
- PUT /api/ocr/schemas/:documentType
  - Requires x-training-token.
  - Updates existing active schema; increments schema_version atomically.
  - Response: Updated active schema.

Built-in document types: REPORT_CHECK_ISSUED, REPORT_LIQUIDATION, REPORT_ADA, EQUIPMENT_MONTHLY, FUEL_TRIP_TICKET, CONSTRUCTION_PROJECT.

**Section sources**
- [server.ts:595-597](file://server.ts#L595-L597)
- [server.ts:599-634](file://server.ts#L599-L634)
- [server.ts:636-679](file://server.ts#L636-L679)
- [migrations/002-ocr-document-schemas.ts:1-46](file://migrations/002-ocr-document-schemas.ts#L1-L46)

### Stickers Reservation
- GET /api/stickers/reserved
  - Returns availableCount, usedCount, and recent stickers.
- POST /api/stickers/reserve
  - Reserves sequential binder codes and QR tokens.
  - Request: { count: number } (1–250).
  - Response: 201 with count and stickers array.

**Section sources**
- [server.ts:1128-1153](file://server.ts#L1128-L1153)
- [server.ts:1155-1195](file://server.ts#L1155-L1195)

### Locations and Categories
Locations:
- GET /api/locations
- POST /api/locations
  - Request: { zone, cabinet, shelf, capacity?, description? }
  - Response: 201 with created location.
- DELETE /api/locations/:id
  - Prevents deletion if binders occupy the location.

Categories:
- GET /api/categories
- POST /api/categories
  - Request: { name, codePrefix, keywords?, description? }
  - Response: 201 with created category.
- PATCH /api/categories/:id
  - Updates name, keywords, description.
- DELETE /api/categories/:id

**Section sources**
- [server.ts:1854-1913](file://server.ts#L1854-L1913)
- [server.ts:1931-2025](file://server.ts#L1931-L2025)

### Circulation Logs and Audits
Circulation logs:
- GET /api/circulation
  - Optional query parameter action filters by action.
  - Returns last 250 entries with location labels.

Audits:
- GET /api/audits
  - Lists audits with summary counts.
- POST /api/audits
  - Creates audit with expected items based on location or cabinet filter.
  - Response: 201 with audit id.
- GET /api/audits/:id
  - Returns audit detail with items.
- POST /api/audits/:id/scan
  - Records scan result for a binder; updates counts.
  - Request: { binderId?, token?, result? }
- POST /api/audits/:id/complete
  - Finalizes audit; marks remaining pending as missing and logs audited actions.

**Section sources**
- [server.ts:2028-2067](file://server.ts#L2028-L2067)
- [server.ts:2070-2096](file://server.ts#L2070-L2096)
- [server.ts:2098-2140](file://server.ts#L2098-L2140)
- [server.ts:2142-2200](file://server.ts#L2142-L2200)
- [server.ts:2202-2264](file://server.ts#L2202-L2264)
- [server.ts:2266-2307](file://server.ts#L2266-L2307)

### Reports
- GET /api/reports
  - Returns totals, byCategory, byCabinet, and recentMovements.

**Section sources**
- [server.ts:2310-2393](file://server.ts#L2310-L2393)

### Cover Images
- GET /api/covers/:filename
  - Safely serves stored cover images from the covers directory.
  - Validates filename and path; returns 404 if not found.

**Section sources**
- [server.ts:750-762](file://server.ts#L750-L762)

### OCR Engine Training and Lexicon
- POST /api/engine/train
  - Requires x-training-token.
  - Proxies to engine’s /train with datasetPath.
  - On success, marks corrections exported and returns training result.
  - Errors: 502 for non-JSON or unreachable engine; 504 for timeouts.
- POST /api/engine/lexicon
  - Requires x-training-token.
  - Proxies to engine’s /lexicon with datasetPath.
  - Errors: 502 for non-JSON or unreachable engine.

Engine-side:
- POST /train
  - Retrains classifier over corpus plus corrections.
  - Returns documents, classes, perClass, corrections, validation metrics, datasetPath, artifacts.
- POST /lexicon
  - Rebuilds lexicon from dataset; returns words added and previous word count.

**Section sources**
- [server.ts:681-722](file://server.ts#L681-L722)
- [server.ts:724-747](file://server.ts#L724-L747)
- [engine/api.py:93-113](file://engine/api.py#L93-L113)

### Real-Time Updates and Integration Patterns
- No WebSocket endpoints are exposed.
- Clients should use polling or event-driven patterns:
  - Poll GET /api/circulation for recent movements.
  - Poll GET /api/audits/:id for audit progress.
  - Use POST /api/binders/batch and POST /api/binders/check-duplicates for batch workflows.
  - For OCR, poll GET /api/engine/corpus to monitor pending corrections and corpus size.

Integration tips:
- Always include Content-Type: application/json for JSON endpoints.
- For training endpoints, include x-training-token header.
- Handle retries for 502/504 errors on OCR and training calls.
- Respect rate limits implied by ENGINE_CONCURRENCY and ENGINE_REQUEST_TIMEOUT_MS.

**Section sources**
- [server.ts:554-593](file://server.ts#L554-L593)
- [server.ts:2028-2067](file://server.ts#L2028-L2067)
- [server.ts:2070-2096](file://server.ts#L2070-L2096)

## Dependency Analysis
The main server depends on:
- SQLite for persistent storage.
- Filesystem for covers and dataset artifacts.
- FastAPI engine for OCR and training.

The engine depends on:
- PaddleOCR for text detection/recognition.
- Dataset folder for training corpus and corrections.

```mermaid
graph LR
Server["Express Server"] --> DB["SQLite"]
Server --> FS["Filesystem"]
Server --> Engine["FastAPI Engine"]
Engine --> Models["Paddle Models"]
Engine --> Dataset["Dataset Folder"]
```

**Diagram sources**
- [server.ts:74-113](file://server.ts#L74-L113)
- [engine/api.py:17-21](file://engine/api.py#L17-L21)

**Section sources**
- [server.ts:74-113](file://server.ts#L74-L113)
- [engine/api.py:17-21](file://engine/api.py#L17-L21)

## Performance Considerations
- ENGINE_CONCURRENCY controls concurrent OCR sessions; default is 1 due to thread-safety constraints.
- ENGINE_REQUEST_TIMEOUT_MS caps per-cover processing time; defaults to 120 seconds, clamped between 1000 and 600000 ms.
- Image size limits:
  - Base64 payload capped at ~8 MB on the server side.
  - Engine upload limit is 12 MB.
- Warmup endpoint reduces cold-start latency by loading models before scanning begins.
- Corpus scanning is done on demand; keep dataset small and organized for faster queries.

Recommendations:
- Pre-warm the engine before peak usage.
- Batch operations where possible (e.g., check-duplicates, batch commit).
- Monitor ENGINE_REQUEST_TIMEOUT_MS and adjust based on workload.

**Section sources**
- [server.ts:17-40](file://server.ts#L17-L40)
- [server.ts:527-550](file://server.ts#L527-L550)
- [server.ts:765-956](file://server.ts#L765-L956)

## Troubleshooting Guide
Common issues and resolutions:
- 503 on training endpoints: Ensure OCR_TRAINING_TOKEN is configured on the server.
- 403 on training endpoints: Verify x-training-token matches the configured value.
- 400 on OCR process: Check imageBase64 format, MIME type, and size limits.
- 502 on OCR process: Engine returned non-JSON or invalid response; inspect engine logs.
- 504 on OCR process: Timeout exceeded; increase ENGINE_REQUEST_TIMEOUT_MS or optimize image size.
- 404 on binder/location/category lookups: Verify IDs exist and are valid.
- 400 on location deletion: Move binders off the shelf before deleting.

Debugging steps:
- Use GET /api/engine/config to verify engine settings.
- Use GET /api/engine/corpus to check dataset and corrections status.
- Use GET /health on the engine for service status and model paths.

**Section sources**
- [server.ts:437-451](file://server.ts#L437-L451)
- [server.ts:765-956](file://server.ts#L765-L956)
- [server.ts:1854-1913](file://server.ts#L1854-L1913)
- [engine/api.py:28-40](file://engine/api.py#L28-L40)

## Conclusion
This API reference covers the full surface of the DocClassifier system, including binder management, OCR processing, training, and operational endpoints. By following the documented request/response schemas, authentication requirements, and error handling patterns, integrators can reliably interact with both the main API and the OCR engine. For real-time updates, polling is recommended given the absence of WebSocket support.