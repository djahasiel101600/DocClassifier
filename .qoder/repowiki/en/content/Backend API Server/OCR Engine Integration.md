# OCR Engine Integration

<cite>
**Referenced Files in This Document**
- [server.ts](file://server.ts)
- [engine/api.py](file://engine/api.py)
- [engine/app.py](file://engine/app.py)
- [engine/paddle_engine.py](file://engine/paddle_engine.py)
- [engine/pipeline.py](file://engine/pipeline.py)
- [engine/preprocess.py](file://engine/preprocess.py)
- [engine/schema.py](file://engine/schema.py)
- [src/lib/api.ts](file://src/lib/api.ts)
- [compose.yaml](file://compose.yaml)
- [Dockerfile.engine](file://Dockerfile.engine)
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
This document explains how the application integrates with the FastAPI OCR engine, covering HTTP client behavior, timeout handling, error propagation, warmup, batch processing, result mapping, configuration options, and health/monitoring integration. The OCR engine is a separate Python service exposing a narrow HTTP surface for health checks, model warmup, image processing, training, and lexicon rebuilds. The Node server acts as the gateway: it validates inputs, forwards images to the engine, maps results into the application domain, records engine runs, and exposes configuration and monitoring endpoints.

## Project Structure
The OCR integration spans three layers:
- Frontend API client: typed helpers that call the Node server.
- Node server: request validation, timeout control, form encoding, response mapping, and persistence.
- FastAPI engine: PaddleOCR adapter, preprocessing, classification, extraction, and schema validation.

```mermaid
graph TB
Client["Scanner / UI"] --> Node["Node Express Server<br/>server.ts"]
Node --> EngineAPI["FastAPI Router<br/>engine/api.py"]
EngineAPI --> Pipeline["Image Pipeline<br/>engine/pipeline.py"]
Pipeline --> Preprocess["Preprocessing<br/>engine/preprocess.py"]
Pipeline --> Paddle["Paddle Adapter<br/>engine/paddle_engine.py"]
Pipeline --> Schema["Response Contract<br/>engine/schema.py"]
```

**Diagram sources**
- [server.ts:510-524](file://server.ts#L510-L524)
- [engine/api.py:22-40](file://engine/api.py#L22-L40)
- [engine/pipeline.py:62-85](file://engine/pipeline.py#L62-L85)
- [engine/preprocess.py:35-60](file://engine/preprocess.py#L35-L60)
- [engine/paddle_engine.py:115-196](file://engine/paddle_engine.py#L115-L196)
- [engine/schema.py:24-71](file://engine/schema.py#L24-L71)

**Section sources**
- [server.ts:17-42](file://server.ts#L17-L42)
- [engine/app.py:1-27](file://engine/app.py#L1-L27)
- [engine/api.py:1-126](file://engine/api.py#L1-L126)
- [engine/pipeline.py:1-164](file://engine/pipeline.py#L1-L164)
- [engine/preprocess.py:1-61](file://engine/preprocess.py#L1-L61)
- [engine/schema.py:1-72](file://engine/schema.py#L1-L72)

## Core Components
- FastAPI router: exposes `/health`, `/warmup`, `/process`, `/train`, and `/lexicon`.
- Paddle adapter: lazy loading, device/model selection, orientation handling, and robust result parsing.
- Pipeline: orchestrates preprocessing, reading, classification, extraction, assessment, and schema validation.
- Node server: config exposure, warmup proxy, process proxy, result mapping, engine run recording, and error translation.
- Frontend client: typed wrappers for engine configuration, warmup, corpus info, training, lexicon rebuild, and cover extraction.

Key responsibilities:
- Timeout enforcement at the Node layer via `AbortSignal.timeout`.
- Strict input validation on both sides (image size, MIME type, schemas payload).
- Deterministic result contract enforced by Pydantic models.
- Health and readiness probes through Docker healthchecks and `/health`.

**Section sources**
- [engine/api.py:28-126](file://engine/api.py#L28-L126)
- [engine/paddle_engine.py:33-196](file://engine/paddle_engine.py#L33-L196)
- [engine/pipeline.py:30-164](file://engine/pipeline.py#L30-L164)
- [engine/preprocess.py:22-60](file://engine/preprocess.py#L22-L60)
- [engine/schema.py:14-71](file://engine/schema.py#L14-L71)
- [server.ts:510-524](file://server.ts#L510-L524)
- [server.ts:526-550](file://server.ts#L526-L550)
- [server.ts:764-956](file://server.ts#L764-L956)
- [src/lib/api.ts:96-190](file://src/lib/api.ts#L96-L190)

## Architecture Overview
The OCR flow starts at the scanner UI, which calls the Node server’s `/api/engine/process`. The server validates the base64 image, builds a multipart form, forwards it to the FastAPI engine’s `/process` endpoint, parses the JSON response, maps fields according to active schemas, records an engine run, and returns a normalized result. Warmup and configuration are proxied or served directly from the Node layer.

```mermaid
sequenceDiagram
participant UI as "Scanner UI"
participant Node as "Node Server"
participant Engine as "FastAPI Engine"
participant Pipeline as "Engine Pipeline"
participant Paddle as "PaddleAdapter"
UI->>Node : POST /api/engine/process {imageBase64, mimeType}
Node->>Node : Validate MIME, size, base64
Node->>Engine : POST /process (multipart file + schemas_json)
Engine->>Pipeline : process_image(image_bytes, document_schemas)
Pipeline->>Paddle : read(image_array)
Paddle-->>Pipeline : LineSet(rows, width, height, rotation)
Pipeline-->>Engine : DocumentResult payload
Engine-->>Node : JSON result
Node->>Node : Map fields, validate confidence, record engine_run
Node-->>UI : Normalized extraction result
```

**Diagram sources**
- [server.ts:764-956](file://server.ts#L764-L956)
- [engine/api.py:59-90](file://engine/api.py#L59-L90)
- [engine/pipeline.py:62-85](file://engine/pipeline.py#L62-L85)
- [engine/paddle_engine.py:200-234](file://engine/paddle_engine.py#L200-L234)

## Detailed Component Analysis

### FastAPI OCR Router
Responsibilities:
- Health probe returning engine info, max dimension, dataset path, and models path.
- Warmup that loads models once and reports elapsed time.
- Process endpoint accepting multipart image and optional document schemas, enforcing size limits and schema payload constraints.
- Training and lexicon rebuild endpoints gated by dataset path resolution.

Error handling:
- Invalid MIME suffixes return 415.
- Empty or oversized uploads return 400/413.
- Invalid JSON schemas return 422.
- Engine errors propagate as 503.

Configuration:
- Dataset directory resolved from payload, environment variable, or default path.

**Section sources**
- [engine/api.py:28-126](file://engine/api.py#L28-L126)

### PaddleOCR Adapter
Responsibilities:
- Lazy initialization of PaddleOCR with configurable device, detection/recognition models, and orientation flags.
- Robust result parsing across PaddleOCR 3.x shapes, raising named contract errors when the shape changes.
- Tracking last inference latency and reporting engine info.

Configuration:
- Device selected from parameter or `ENGINE_DEVICE`.
- Models selected from parameters or `ENGINE_DET_MODEL`/`ENGINE_REC_MODEL`.
- MKLDNN toggle controlled by `ENGINE_MKLDNN`.

Error handling:
- Import failures and initialization failures raise `EngineError`.
- Inference failures raise `EngineError`.
- Unexpected result shapes raise `EngineContractError`.

**Section sources**
- [engine/paddle_engine.py:33-196](file://engine/paddle_engine.py#L33-L196)
- [engine/paddle_engine.py:200-292](file://engine/paddle_engine.py#L200-L292)

### Image Processing Pipeline
Responsibilities:
- Preprocess bytes to BGR array with EXIF orientation, resizing, and contrast normalization.
- Read lines via the engine, classify document type, extract fields, assess confidence, and build a validated response.
- Include engine metadata such as name, version, models, device, ms, page rotation, and image dimensions.

Validation:
- Output validated against `DocumentResult`; mismatches raise `ValueError`.

**Section sources**
- [engine/pipeline.py:62-164](file://engine/pipeline.py#L62-L164)
- [engine/preprocess.py:22-60](file://engine/preprocess.py#L22-L60)
- [engine/schema.py:14-71](file://engine/schema.py#L14-L71)

### Node Server Integration
Responsibilities:
- Expose engine configuration including engine name, device, max dimension, models, concurrency, and timeout.
- Proxy warmup to the engine and translate non-JSON responses.
- Proxy `/process`:
  - Validate MIME and base64 content.
  - Build multipart form with image and active schemas.
  - Enforce timeout using `AbortSignal.timeout`.
  - Parse and validate JSON response; map fields according to active schema.
  - Record engine run details including raw text, lines, evidence, scores, and engine metrics.
  - Return normalized extraction result.

Timeout and error propagation:
- Timeouts produce 504 with a message indicating the cover remains staged.
- Non-JSON or invalid responses produce 502 with descriptive errors.
- Upstream 4xx status codes are forwarded where appropriate.

Batch processing:
- Batch commit endpoint persists multiple binders in a transaction, validates metadata, saves cover images, and logs circulation events.
- Duplicate checking compares staged items against registry and intra-batch items using normalized title/date/series/volume heuristics.

**Section sources**
- [server.ts:17-42](file://server.ts#L17-L42)
- [server.ts:510-524](file://server.ts#L510-L524)
- [server.ts:526-550](file://server.ts#L526-L550)
- [server.ts:764-956](file://server.ts#L764-L956)
- [server.ts:1234-1403](file://server.ts#L1234-L1403)
- [server.ts:1405-1522](file://server.ts#L1405-L1522)

### Frontend API Client
Responsibilities:
- Typed wrappers for engine configuration, warmup, corpus summary, training, lexicon rebuild, and cover extraction.
- Base request helper normalizes headers and throws on non-OK responses.

Usage patterns:
- `getEngineConfig()` provides runtime settings for the scanner UI.
- `warmEngine()` triggers model warmup before scanning.
- `extractCoverOcr()` sends base64 image and MIME type to the Node server.

**Section sources**
- [src/lib/api.ts:17-30](file://src/lib/api.ts#L17-L30)
- [src/lib/api.ts:96-190](file://src/lib/api.ts#L96-L190)

### Configuration Options
Environment variables controlling engine behavior and Node integration:
- `ENGINE_URL`: Target FastAPI engine URL.
- `ENGINE_REQUEST_TIMEOUT_MS`: Request timeout in milliseconds (validated between 1000 and 600000).
- `ENGINE_MAX_DIMENSION`: Maximum image dimension used during preprocessing.
- `ENGINE_CONCURRENCY`: Concurrency limit for engine requests.
- `ENGINE_DEVICE`: Device selection (`cpu` or other supported devices).
- `ENGINE_DET_MODEL` / `ENGINE_REC_MODEL`: Detection and recognition model names.
- `ENGINE_MKLDNN`: Enable oneDNN acceleration when healthy.
- `DATASET_DIR` / `ENGINE_DATASET_DIR`: Shared dataset directory for corrections and training.
- `OCR_TRAINING_TOKEN`: Required for training and lexicon operations.

Docker Compose wiring:
- App container depends on engine health.
- Engine container exposes `/health` for readiness.
- Volumes persist dataset, models, and lexicon artifacts.

**Section sources**
- [server.ts:17-42](file://server.ts#L17-L42)
- [compose.yaml:11-23](file://compose.yaml#L11-L23)
- [compose.yaml:49-92](file://compose.yaml#L49-L92)
- [Dockerfile.engine:10-15](file://Dockerfile.engine#L10-L15)
- [Dockerfile.engine:39-50](file://Dockerfile.engine#L39-L50)
- [Dockerfile.engine:58-63](file://Dockerfile.engine#L58-L63)

### Health Check Endpoints and Monitoring Integration
- FastAPI `/health` returns service status, version, engine info, max dimension, dataset path, and models path.
- Docker healthcheck polls `/health` with a generous start period due to model load time.
- Node `/api/engine/config` exposes runtime configuration without requiring a live engine probe.
- Engine runs are recorded in the database with timing, line counts, review reasons, field evidence, and raw text for auditing and retraining.

**Section sources**
- [engine/api.py:28-40](file://engine/api.py#L28-L40)
- [compose.yaml:82-92](file://compose.yaml#L82-L92)
- [server.ts:510-524](file://server.ts#L510-L524)
- [server.ts:897-920](file://server.ts#L897-L920)

### Result Mapping Between Services
The pipeline produces a `DocumentResult` containing:
- Five clerk-facing fields: title, unitCode, seriesCode, dateCoverage, volumeInfo.
- Routing and presentation fields: suggestedCategoryPrefix, matchedCategoryId, rawCoverText, confidence, confidenceReason.
- Classification fields: documentType, typeConfidence, schemaVersion, metadata, metadataSchema.
- Evidence fields: reviewReasons, fieldEvidence, fieldScores, lines.
- Engine metadata: name, version, models, device, ms, pageRotation, width, height.

The Node server:
- Validates confidence values.
- Looks up active schema fields and filters metadata accordingly.
- Records engine run details and returns a normalized result including mapped metadata and engine run ID.

**Section sources**
- [engine/schema.py:14-71](file://engine/schema.py#L14-L71)
- [engine/pipeline.py:88-164](file://engine/pipeline.py#L88-L164)
- [server.ts:842-944](file://server.ts#L842-L944)

### Warmup Mechanism
- The engine’s `/warmup` loads models and returns elapsed time plus engine info.
- The Node server proxies this endpoint and translates non-JSON responses.
- The frontend can call `warmEngine()` before scanning to avoid cold-start latency.

**Section sources**
- [engine/api.py:43-56](file://engine/api.py#L43-L56)
- [server.ts:526-550](file://server.ts#L526-L550)
- [src/lib/api.ts:101-103](file://src/lib/api.ts#L101-L103)

### Batch Processing Capabilities
- Batch duplicate check compares staged items against registry and intra-batch items using normalized title/date/series/volume logic.
- Batch commit persists binders in a transaction, validates metadata, saves cover images, marks stickers used, and logs circulation events.
- The frontend queues OCR jobs and updates per-item state, including error states when extraction fails.

**Section sources**
- [server.ts:1234-1403](file://server.ts#L1234-L1403)
- [server.ts:1405-1522](file://server.ts#L1405-L1522)
- [src/components/BatchScannerView.tsx:1050-1074](file://src/components/BatchScannerView.tsx#L1050-L1074)

### Error Handling and Propagation
- FastAPI routes convert `EngineError` to 503 and validation errors to 422.
- Node server enforces timeouts, translates upstream errors, and returns 502/504 with clear messages.
- Integration tests verify non-JSON upstream handling and timeout behavior.

**Section sources**
- [engine/api.py:85-90](file://engine/api.py#L85-L90)
- [server.ts:816-855](file://server.ts#L816-L855)
- [tests/integration/test-api-contract.test.js:281-349](file://tests/integration/test-api-contract.test.js#L281-L349)

## Dependency Analysis
The integration has clear boundaries:
- Frontend depends on the Node API client module.
- Node server depends on environment configuration, filesystem, SQLite, and the FastAPI engine over HTTP.
- FastAPI engine depends on PaddleOCR, preprocessing utilities, classification/extraction modules, and Pydantic schema validation.

```mermaid
graph LR
Client["Frontend Client<br/>src/lib/api.ts"] --> Node["Node Server<br/>server.ts"]
Node --> Engine["FastAPI Engine<br/>engine/api.py"]
Engine --> Pipeline["Pipeline<br/>engine/pipeline.py"]
Pipeline --> Preprocess["Preprocess<br/>engine/preprocess.py"]
Pipeline --> Paddle["PaddleAdapter<br/>engine/paddle_engine.py"]
Pipeline --> Schema["Schema<br/>engine/schema.py"]
```

**Diagram sources**
- [src/lib/api.ts:96-190](file://src/lib/api.ts#L96-L190)
- [server.ts:510-524](file://server.ts#L510-L524)
- [engine/api.py:22-40](file://engine/api.py#L22-L40)
- [engine/pipeline.py:62-85](file://engine/pipeline.py#L62-L85)
- [engine/preprocess.py:35-60](file://engine/preprocess.py#L35-L60)
- [engine/paddle_engine.py:115-196](file://engine/paddle_engine.py#L115-L196)
- [engine/schema.py:24-71](file://engine/schema.py#L24-L71)

**Section sources**
- [src/lib/api.ts:96-190](file://src/lib/api.ts#L96-L190)
- [server.ts:510-524](file://server.ts#L510-L524)
- [engine/api.py:22-40](file://engine/api.py#L22-L40)
- [engine/pipeline.py:62-85](file://engine/pipeline.py#L62-L85)
- [engine/preprocess.py:35-60](file://engine/preprocess.py#L35-L60)
- [engine/paddle_engine.py:115-196](file://engine/paddle_engine.py#L115-L196)
- [engine/schema.py:24-71](file://engine/schema.py#L24-L71)

## Performance Considerations
- Preprocessing caps image dimensions to bound memory and latency while preserving accuracy thresholds.
- Paddle adapter uses lazy loading to avoid paying model load costs for health-only requests.
- OneDNN acceleration is disabled by default due to known incompatibilities; enable only where verified.
- Concurrency is bounded to protect the single-threaded PP-OCR session.
- Engine runs record timing and line counts for observability and tuning.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- Non-JSON engine response: Node returns 502 with detail; verify upstream FastAPI route and ensure JSON payloads.
- Timeout errors: Node returns 504; increase `ENGINE_REQUEST_TIMEOUT_MS` or investigate engine latency.
- Invalid image format or size: Node rejects unsupported MIME types and oversized base64 data; ensure JPEG/PNG/WebP under 8 MB.
- Missing confidence value: Node returns 502 if confidence is not high/medium/low; inspect engine output and schema mapping.
- Model load failures: Engine returns 503; check `ENGINE_DEVICE`, model names, and `ENGINE_MKLDNN` setting.
- Health check failures: Ensure `/health` responds within the configured start period; confirm Paddle import and model cache availability.

**Section sources**
- [server.ts:816-855](file://server.ts#L816-L855)
- [server.ts:945-955](file://server.ts#L945-L955)
- [engine/api.py:85-90](file://engine/api.py#L85-L90)
- [engine/paddle_engine.py:150-184](file://engine/paddle_engine.py#L150-L184)
- [compose.yaml:82-92](file://compose.yaml#L82-L92)

## Conclusion
The OCR integration follows a clean separation of concerns: the FastAPI engine owns model lifecycle and inference, the Node server handles protocol translation, validation, timeouts, and domain mapping, and the frontend client provides typed access. Configuration is centralized through environment variables, health checks are exposed for orchestration, and error paths are explicit and user-friendly. Batch processing and correction workflows complete the learning loop, enabling continuous improvement of classification and extraction quality.

[No sources needed since this section summarizes without analyzing specific files]