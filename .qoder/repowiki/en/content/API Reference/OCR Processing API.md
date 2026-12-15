# OCR Processing API

<cite>
**Referenced Files in This Document**
- [engine/app.py](file://engine/app.py)
- [engine/api.py](file://engine/api.py)
- [engine/pipeline.py](file://engine/pipeline.py)
- [engine/schema.py](file://engine/schema.py)
- [engine/classify.py](file://engine/classify.py)
- [engine/extract.py](file://engine/extract.py)
- [engine/confidence.py](file://engine/confidence.py)
- [engine/paddle_engine.py](file://engine/paddle_engine.py)
- [server.ts](file://server.ts)
- [README.md](file://README.md)
- [engine/tests/test_api.py](file://engine/tests/test_api.py)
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
10. [Appendices](#appendices)

## Introduction
This document describes the OCR processing endpoints for the DocClassifier system. It covers:
- The main image processing endpoint that accepts base64-encoded images and returns OCR results with classification confidence scores.
- Request schema for image upload, supported MIME types, size limits, and response format including extracted fields, document type classification, and confidence metrics.
- Engine configuration endpoints for retrieving OCR engine settings.
- Warmup procedures to preload models.
- Health check endpoints.
- Example requests, error responses for invalid formats, and integration patterns for batch processing workflows.

The OCR pipeline is intentionally deterministic: recognition comes from PaddleOCR (PP-OCRv5), extraction uses rules plus line geometry, and confidence is assessed per field. A blank or faded cover is a valid low-confidence result rather than an error.

## Project Structure
The OCR service has two cooperating layers:
- Node application layer exposing `/api/engine/*` endpoints and proxying to the Python FastAPI engine.
- Python FastAPI engine implementing health, warmup, process, training, and lexicon endpoints.

```mermaid
graph TB
Client["Client App"] --> NodeAPI["Node API Server<br/>server.ts"]
NodeAPI --> EngineAPI["FastAPI Engine<br/>engine/app.py + engine/api.py"]
EngineAPI --> Pipeline["Pipeline<br/>engine/pipeline.py"]
Pipeline --> Classify["Classification<br/>engine/classify.py"]
Pipeline --> Extract["Field Extraction<br/>engine/extract.py"]
Pipeline --> Confidence["Confidence Assessment<br/>engine/confidence.py"]
Pipeline --> Schema["Response Schema<br/>engine/schema.py"]
Pipeline --> Paddle["PaddleEngine<br/>engine/paddle_engine.py"]
```

**Diagram sources**
- [server.ts:765-949](file://server.ts#L765-L949)
- [engine/app.py:1-27](file://engine/app.py#L1-L27)
- [engine/api.py:1-126](file://engine/api.py#L1-L126)
- [engine/pipeline.py:1-164](file://engine/pipeline.py#L1-L164)
- [engine/classify.py:1-222](file://engine/classify.py#L1-L222)
- [engine/extract.py:1-449](file://engine/extract.py#L1-L449)
- [engine/confidence.py:1-164](file://engine/confidence.py#L1-L164)
- [engine/schema.py:1-72](file://engine/schema.py#L1-L72)
- [engine/paddle_engine.py:1-292](file://engine/paddle_engine.py#L1-L292)

**Section sources**
- [engine/app.py:1-27](file://engine/app.py#L1-L27)
- [engine/api.py:1-126](file://engine/api.py#L1-L126)
- [server.ts:765-949](file://server.ts#L765-L949)

## Core Components
- Health probe: Returns service status, engine info, max dimension, dataset path, and models path.
- Warmup: Preloads the OCR engine so the first scanned cover is not penalized by cold start.
- Process: Accepts multipart image upload with optional document schemas; returns a validated `DocumentResult`.
- Configuration: Node layer exposes engine configuration such as engine name, device, model names, concurrency, and timeout.
- Proxy behavior: The Node server validates inputs, enforces size limits, forwards to the engine via multipart form, and maps errors.

Key behaviors:
- Supported image formats: JPEG, PNG, WebP.
- Size limits: Node layer enforces ~8 MB base64 payload; engine layer enforces 12 MB raw bytes.
- Response includes extracted fields, classification, confidence, evidence, and engine metadata.

**Section sources**
- [engine/api.py:28-91](file://engine/api.py#L28-L91)
- [engine/pipeline.py:62-164](file://engine/pipeline.py#L62-L164)
- [engine/schema.py:14-72](file://engine/schema.py#L14-L72)
- [server.ts:510-550](file://server.ts#L510-L550)
- [server.ts:765-949](file://server.ts#L765-L949)

## Architecture Overview
The request flow for OCR processing:
1. Client sends JSON `{ imageBase64, mimeType }` to Node’s `/api/engine/process`.
2. Node validates MIME type, decodes base64, checks size, builds multipart form, and forwards to engine’s `/process`.
3. Engine validates file suffix and size, optionally parses document schemas, runs preprocessing, OCR, classification, extraction, and confidence assessment.
4. Engine returns a validated `DocumentResult`; Node maps it into its response shape and records an engine run.

```mermaid
sequenceDiagram
participant Client as "Client"
participant Node as "Node API<br/>server.ts"
participant Engine as "FastAPI Engine<br/>engine/api.py"
participant Pipeline as "Pipeline<br/>engine/pipeline.py"
participant OCR as "PaddleEngine<br/>engine/paddle_engine.py"
Client->>Node : POST /api/engine/process {imageBase64, mimeType}
Node->>Node : Validate MIME, decode base64, enforce size
Node->>Engine : POST /process (multipart file + schemas_json)
Engine->>Engine : Validate suffix, size, parse schemas
Engine->>Pipeline : process_image(image_bytes, document_schemas)
Pipeline->>OCR : read(image)
OCR-->>Pipeline : LineSet (text, score, box, rotation)
Pipeline->>Pipeline : classify -> extract -> assess -> validate
Pipeline-->>Engine : DocumentResult
Engine-->>Node : JSON DocumentResult
Node->>Node : Map fields, record engine_run
Node-->>Client : JSON response with fields, confidence, evidence
```

**Diagram sources**
- [server.ts:765-949](file://server.ts#L765-L949)
- [engine/api.py:59-91](file://engine/api.py#L59-L91)
- [engine/pipeline.py:62-164](file://engine/pipeline.py#L62-L164)
- [engine/paddle_engine.py:200-234](file://engine/paddle_engine.py#L200-L234)

## Detailed Component Analysis

### Health Check Endpoint
- Method: GET
- Path: `/health` (engine)
- Purpose: Return service status, engine info, max dimension, dataset path, and models path.
- Response fields include `status`, `service`, `version`, `engine`, `maxDimension`, `datasetPath`, and `modelsPath`.

Example usage:
- Call before processing to verify readiness and retrieve engine capabilities.

Error handling:
- No explicit error cases; always returns a healthy status object.

**Section sources**
- [engine/api.py:28-40](file://engine/api.py#L28-L40)

### Warmup Endpoint
- Method: POST
- Path: `/warmup` (engine)
- Purpose: Load models once to avoid cold-start latency on the first scanned cover.
- Response fields include `loaded`, `ms`, and `engine`.

Integration pattern:
- Invoke at startup or via UI “Preload” button to ensure fast first inference.

Error handling:
- If engine warmup fails, returns HTTP 503 with detail.

**Section sources**
- [engine/api.py:43-56](file://engine/api.py#L43-L56)
- [engine/paddle_engine.py:186-196](file://engine/paddle_engine.py#L186-L196)

### Image Processing Endpoint (Engine Layer)
- Method: POST
- Path: `/process` (engine)
- Input:
  - Multipart form field `file`: image bytes.
  - Optional form field `schemas_json`: JSON array describing custom document schemas.
- Validation:
  - Allowed suffixes: `.jpg`, `.jpeg`, `.png`, `.webp`.
  - Max upload: 12 MB raw bytes.
  - Empty content rejected.
  - `schemas_json` must be a list; too large payloads rejected.
- Processing:
  - Preprocess image bytes.
  - Run OCR via engine.
  - Classify document type.
  - Extract fields deterministically.
  - Assess confidence and build response.
- Response: Validated `DocumentResult` including fields, classification, confidence, evidence, lines, and engine metadata.

Error responses:
- 415: Unsupported file suffix.
- 400: Empty uploaded image.
- 413: Image exceeds 12 MB or schema payload too large.
- 422: Invalid JSON schema or ValueError during processing.
- 503: Engine error (e.g., Paddle initialization/inference failure).

**Section sources**
- [engine/api.py:59-91](file://engine/api.py#L59-L91)
- [engine/pipeline.py:62-164](file://engine/pipeline.py#L62-L164)
- [engine/schema.py:14-72](file://engine/schema.py#L14-L72)

### Image Processing Endpoint (Node Proxy Layer)
- Method: POST
- Path: `/api/engine/process` (node)
- Input:
  - JSON body: `{ imageBase64: string, mimeType: string }`.
- Validation:
  - MIME normalized and restricted to `image/jpeg`, `image/png`, `image/webp`.
  - Base64 decoded and checked for emptiness, length, and format.
  - Enforced maximum ~8 MB payload.
- Forwarding:
  - Builds multipart form with `file` and `schemas_json` (active schemas).
  - Proxies to engine’s `/process` with timeout.
- Response mapping:
  - Maps engine fields to Node response shape.
  - Records engine run details in database.
  - Validates confidence value presence.

Error responses:
- 400: Missing/invalid input, unsupported MIME, empty/invalid/too-large base64.
- 502: Non-JSON engine response or invalid engine payload.
- 504: Timeout when engine does not respond within configured limit.

**Section sources**
- [server.ts:765-949](file://server.ts#L765-L949)
- [tests/integration/test-api-contract.test.js:416-460](file://tests/integration/test-api-contract.test.js#L416-L460)

### Engine Configuration Endpoint
- Method: GET
- Path: `/api/engine/config` (node)
- Purpose: Report engine settings without probing the engine.
- Response fields:
  - `engine`: Engine name (e.g., PP-OCRv5).
  - `device`: Device reported by configuration.
  - `maxDimension`: Maximum dimension used for preprocessing.
  - `models`: List of detection and recognition model names.
  - `concurrency`: Number of concurrent covers processed.
  - `timeoutMs`: Per-cover timeout.

**Section sources**
- [server.ts:510-550](file://server.ts#L510-L550)

### Classification and Confidence Models
- Classification:
  - Rule-based matching over spaced and squashed text views.
  - Custom document types matched via keywords defined in schemas.
  - Optional linear fallback classifier gated by decision score and margin thresholds.
- Confidence assessment:
  - Per-field scoring based on recognizer line scores, rule strength, and spacing certainty.
  - Overall confidence capped at medium until calibrated.
  - Review reasons explain missing fields, uncertain spacing, unknown type, and heuristic evidence.

**Section sources**
- [engine/classify.py:1-222](file://engine/classify.py#L1-L222)
- [engine/confidence.py:1-164](file://engine/confidence.py#L1-L164)

### Field Extraction Logic
- Deterministic rules extract title, unit code, series code, date coverage, and volume info.
- Label adjacency uses line geometry to associate labels with values.
- Re-spacing uses lexicon to recover word boundaries for free-text values.
- Evidence tracks which lines contributed to each field.

**Section sources**
- [engine/extract.py:1-449](file://engine/extract.py#L1-L449)

### Response Schema
- `DocumentResult` enforces strict output contract with extra fields forbidden.
- Includes five filing fields, suggested category prefix, matched category ID, raw cover text, confidence level, confidence reason, document type, type confidence, schema version, metadata, metadata schema, review reasons, field evidence, field scores, lines, and engine info.

**Section sources**
- [engine/schema.py:14-72](file://engine/schema.py#L14-L72)

### Paddle Engine Adapter
- Lazy loading of PaddleOCR with configurable device and models.
- Orientation classification enabled for vertical spine labels.
- Defensive parsing of PaddleOCR result shapes across versions.
- Error propagation as `EngineError` for load/inference failures.

**Section sources**
- [engine/paddle_engine.py:115-234](file://engine/paddle_engine.py#L115-L234)
- [engine/paddle_engine.py:237-292](file://engine/paddle_engine.py#L237-L292)

## Dependency Analysis
The OCR processing depends on layered modules:
- Node server proxies and validates client requests.
- FastAPI router exposes endpoints and delegates to pipeline.
- Pipeline orchestrates preprocessing, OCR, classification, extraction, and confidence assessment.
- Schema ensures response integrity.
- Paddle engine provides OCR capability and error contracts.

```mermaid
graph LR
Node["server.ts"] --> Router["engine/api.py"]
Router --> Pipeline["engine/pipeline.py"]
Pipeline --> Classify["engine/classify.py"]
Pipeline --> Extract["engine/extract.py"]
Pipeline --> Confidence["engine/confidence.py"]
Pipeline --> Schema["engine/schema.py"]
Pipeline --> Paddle["engine/paddle_engine.py"]
```

**Diagram sources**
- [server.ts:765-949](file://server.ts#L765-L949)
- [engine/api.py:1-126](file://engine/api.py#L1-L126)
- [engine/pipeline.py:1-164](file://engine/pipeline.py#L1-L164)
- [engine/classify.py:1-222](file://engine/classify.py#L1-L222)
- [engine/extract.py:1-449](file://engine/extract.py#L1-L449)
- [engine/confidence.py:1-164](file://engine/confidence.py#L1-L164)
- [engine/schema.py:1-72](file://engine/schema.py#L1-L72)
- [engine/paddle_engine.py:1-292](file://engine/paddle_engine.py#L1-L292)

**Section sources**
- [engine/pipeline.py:1-164](file://engine/pipeline.py#L1-L164)
- [engine/api.py:1-126](file://engine/api.py#L1-L126)

## Performance Considerations
- Warmup preloads models to avoid cold-start latency on the first cover.
- Concurrency is limited to one cover in flight because Paddle sessions are not thread-safe.
- Timeouts protect against slow upstream engines; Node layer enforces per-request timeouts.
- Response payload includes engine timing (`engine.ms`) and page dimensions for diagnostics.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- Unsupported file suffix: Ensure uploads use `.jpg`, `.jpeg`, `.png`, or `.webp`.
- Empty or undecodable image: Verify base64 validity and MIME type; engine rejects non-image bytes.
- Too large payload: Keep base64 under ~8 MB (Node) and raw bytes under 12 MB (engine).
- Invalid schema JSON: Provide a well-formed JSON array; ensure it is not excessively large.
- Engine unavailable or non-JSON response: Node returns 502 with descriptive error; verify engine URL and connectivity.
- Timeout: Increase `ENGINE_REQUEST_TIMEOUT_MS` if necessary; Node returns 504 on timeout.

Validation references:
- Engine tests assert status codes for invalid formats and malformed schemas.
- Integration tests verify proxy behavior, timeouts, and error mapping.

**Section sources**
- [engine/api.py:64-91](file://engine/api.py#L64-L91)
- [engine/tests/test_api.py:103-129](file://engine/tests/test_api.py#L103-L129)
- [tests/integration/test-api-contract.test.js:263-275](file://tests/integration/test-api-contract.test.js#L263-L275)
- [tests/integration/test-api-contract.test.js:443-460](file://tests/integration/test-api-contract.test.js#L443-L460)

## Conclusion
The OCR processing API provides a robust, deterministic pipeline for extracting fields and classifying documents from scanned covers. It enforces clear input constraints, returns rich evidence and confidence metrics, and integrates smoothly with batch workflows through the Node proxy layer. Use the health and warmup endpoints to ensure readiness, and rely on the configuration endpoint to understand runtime settings.

[No sources needed since this section summarizes without analyzing specific files]

## Appendices

### Request Schemas and Limits
- Node endpoint `/api/engine/process`:
  - Body: `{ imageBase64: string, mimeType: string }`.
  - Supported MIME types: `image/jpeg`, `image/png`, `image/webp`.
  - Base64 validation: non-empty, valid base64 characters, length below threshold.
  - Payload size: approximately up to 8 MB.
- Engine endpoint `/process`:
  - Form fields: `file` (image bytes), optional `schemas_json` (JSON array).
  - Allowed suffixes: `.jpg`, `.jpeg`, `.png`, `.webp`.
  - Raw byte limit: 12 MB.
  - Schema payload limit: 100,000 characters.

**Section sources**
- [server.ts:765-815](file://server.ts#L765-L815)
- [engine/api.py:64-91](file://engine/api.py#L64-L91)

### Response Format
- Top-level fields:
  - `title`, `unitCode`, `seriesCode`, `dateCoverage`, `volumeInfo`.
  - `suggestedCategoryPrefix`, `matchedCategoryId`, `rawCoverText`.
  - `confidence` (`high`, `medium`, `low`), `confidenceReason`.
  - `documentType`, `typeConfidence`, `schemaVersion`.
  - `metadata`, `metadataSchema`.
  - `reviewReasons`, `fieldEvidence`, `fieldScores`.
  - `lines`: list of recognized text lines with id, text, score, box, rotation.
  - `engine`: name, version, models, device, ms, pageRotation, width, height.
  - `engineRunId` (Node layer): numeric identifier for the recorded engine run.

**Section sources**
- [engine/schema.py:14-72](file://engine/schema.py#L14-L72)
- [server.ts:842-944](file://server.ts#L842-L944)

### Example Requests and Responses
- Example request to Node:
  - POST `/api/engine/process` with `{ imageBase64: "...", mimeType: "image/jpeg" }`.
- Example successful response:
  - Contains all documented fields, including `documentType`, `confidence`, `reviewReasons`, `lines`, and `engine`.
- Example error responses:
  - 400: Invalid input or unsupported MIME.
  - 415: Unsupported file suffix (engine).
  - 413: Too large payload (engine).
  - 422: Invalid schema JSON or processing error (engine).
  - 502: Non-JSON engine response or invalid payload (node).
  - 504: Timeout (node).

**Section sources**
- [tests/integration/test-api-contract.test.js:416-460](file://tests/integration/test-api-contract.test.js#L416-L460)
- [engine/tests/test_api.py:103-129](file://engine/tests/test_api.py#L103-L129)

### Batch Processing Integration Patterns
- Preload models:
  - Call `POST /api/engine/warmup` before starting batch scans.
- Configure engine:
  - Read `GET /api/engine/config` to obtain device, models, concurrency, and timeout.
- Process images:
  - Send base64 images with MIME type to `POST /api/engine/process`.
  - Handle timeouts and non-JSON responses gracefully.
- Record and audit:
  - Use `engineRunId` to correlate results with stored engine runs.

**Section sources**
- [server.ts:510-550](file://server.ts#L510-L550)
- [server.ts:765-949](file://server.ts#L765-L949)
- [README.md:76-78](file://README.md#L76-L78)