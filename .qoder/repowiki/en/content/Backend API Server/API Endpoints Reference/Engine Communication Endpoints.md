# Engine Communication Endpoints

<cite>
**Referenced Files in This Document**
- [server.ts](file://server.ts)
- [engine/api.py](file://engine/api.py)
- [engine/app.py](file://engine/app.py)
- [engine/pipeline.py](file://engine/pipeline.py)
- [engine/schema.py](file://engine/schema.py)
- [engine/preprocess.py](file://engine/preprocess.py)
- [engine/train.py](file://engine/train.py)
- [engine/dataset.py](file://engine/dataset.py)
- [engine/paddle_engine.py](file://engine/paddle_engine.py)
- [tests/integration/test-api-contract.test.js](file://tests/integration/test-api-contract.test.js)
- [engine/tests/test_api.py](file://engine/tests/test_api.py)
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
This document provides comprehensive API documentation for OCR engine communication endpoints used by the DocClassifier system. It covers image processing, configuration retrieval, model warmup, dataset statistics, classifier training, and lexicon rebuilding. The documentation includes request/response schemas, error handling (especially timeouts), health checks, progress reporting, file size limits, supported formats, MIME type handling, concurrent processing constraints, batch workflows, error recovery strategies, and performance optimization techniques.

## Project Structure
The OCR engine is implemented as a FastAPI service behind an Express proxy. The Express server exposes higher-level endpoints that accept base64 images and forward them to the Python engine using multipart form data. The Python engine performs preprocessing, OCR inference, classification, extraction, confidence assessment, and response validation.

```mermaid
graph TB
Client["Client"] --> Express["Express Server<br/>server.ts"]
Express --> EngineFastAPI["FastAPI Engine<br/>engine/app.py + engine/api.py"]
EngineFastAPI --> Pipeline["Pipeline<br/>engine/pipeline.py"]
Pipeline --> Preprocess["Preprocessing<br/>engine/preprocess.py"]
Pipeline --> PaddleEngine["PaddleOCR Adapter<br/>engine/paddle_engine.py"]
Pipeline --> Schema["Response Schema<br/>engine/schema.py"]
Express --> DB["SQLite Database"]
```

**Diagram sources**
- [server.ts:510-524](file://server.ts#L510-L524)
- [engine/app.py:21-27](file://engine/app.py#L21-L27)
- [engine/api.py:22-26](file://engine/api.py#L22-L26)
- [engine/pipeline.py:62-85](file://engine/pipeline.py#L62-L85)
- [engine/preprocess.py:35-61](file://engine/preprocess.py#L35-L61)
- [engine/paddle_engine.py:115-196](file://engine/paddle_engine.py#L115-L196)
- [engine/schema.py:14-72](file://engine/schema.py#L14-L72)

**Section sources**
- [server.ts:510-524](file://server.ts#L510-L524)
- [engine/app.py:1-27](file://engine/app.py#L1-L27)
- [engine/api.py:1-126](file://engine/api.py#L1-L126)

## Core Components
- Express proxy layer: validates inputs, enforces timeouts, proxies requests to the engine, and normalizes responses.
- FastAPI engine layer: defines narrow HTTP surface with health, warmup, process, train, and lexicon endpoints.
- Pipeline orchestration: preprocesses images, runs OCR, classifies, extracts fields, assesses confidence, and builds validated responses.
- Data models: Pydantic schema enforcing strict output contracts.
- Training and corpus utilities: build corpus from folder transcripts and corrections, train classifier, rebuild lexicon.

**Section sources**
- [server.ts:765-956](file://server.ts#L765-L956)
- [engine/api.py:28-114](file://engine/api.py#L28-L114)
- [engine/pipeline.py:62-164](file://engine/pipeline.py#L62-L164)
- [engine/schema.py:14-72](file://engine/schema.py#L14-L72)
- [engine/train.py:22-76](file://engine/train.py#L22-L76)
- [engine/dataset.py:73-137](file://engine/dataset.py#L73-L137)

## Architecture Overview
The OCR workflow begins at the Express endpoint POST /api/engine/process. The client sends base64-encoded image bytes and MIME type. The server validates format and size, decodes base64, constructs a multipart/form-data payload, and forwards it to the FastAPI engine’s POST /engine/process. The engine preprocesses the image, runs PaddleOCR inference, classifies the document, extracts fields, computes confidence, and returns a validated JSON payload. The Express layer records an engine run and returns normalized results to the client.

```mermaid
sequenceDiagram
participant Client as "Client"
participant Express as "Express Server"
participant Engine as "FastAPI Engine"
participant Pipeline as "Pipeline"
participant Preprocess as "Preprocess"
participant Paddle as "PaddleEngine"
participant Schema as "Schema"
Client->>Express : POST /api/engine/process {imageBase64, mimeType}
Express->>Express : Validate MIME & size
Express->>Engine : POST /engine/process (multipart file + schemas_json)
Engine->>Pipeline : process_image(image_bytes, document_schemas)
Pipeline->>Preprocess : preprocess(image_bytes)
Preprocess-->>Pipeline : BGR uint8 array
Pipeline->>Paddle : read(array)
Paddle-->>Pipeline : LineSet
Pipeline->>Pipeline : classify + extract + assess
Pipeline->>Schema : validate DocumentResult
Schema-->>Pipeline : validated dict
Pipeline-->>Engine : result dict
Engine-->>Express : JSON result
Express->>Express : Record engine_run
Express-->>Client : Normalized result
```

**Diagram sources**
- [server.ts:765-956](file://server.ts#L765-L956)
- [engine/api.py:59-91](file://engine/api.py#L59-L91)
- [engine/pipeline.py:62-164](file://engine/pipeline.py#L62-L164)
- [engine/preprocess.py:35-61](file://engine/preprocess.py#L35-L61)
- [engine/paddle_engine.py:200-234](file://engine/paddle_engine.py#L200-L234)
- [engine/schema.py:40-72](file://engine/schema.py#L40-L72)

## Detailed Component Analysis

### GET /api/engine/config
Retrieves engine configuration exposed by the Express server. It reports engine name, device, maximum dimension, models, concurrency, and timeout.

Request
- Method: GET
- Path: /api/engine/config
- Headers: None required

Response
- Status: 200 OK
- Body fields:
  - engine: string (e.g., "PP-OCRv5")
  - device: string (e.g., "cpu")
  - maxDimension: number
  - models: array of strings
  - concurrency: number
  - timeoutMs: number

Error Handling
- No explicit errors; always returns configuration.

Examples
- See integration test assertions for expected values.

**Section sources**
- [server.ts:515-524](file://server.ts#L515-L524)
- [tests/integration/test-api-contract.test.js:210-218](file://tests/integration/test-api-contract.test.js#L210-L218)

### POST /api/engine/warmup
Warms up the OCR engine so the first scanned cover is not penalized by cold start latency. The Express endpoint proxies to the FastAPI engine’s warmup endpoint.

Request
- Method: POST
- Path: /api/engine/warmup
- Headers: None required

Response
- Status: 200 OK on success
- Body fields:
  - loaded: boolean
  - ms: number (warmup duration)
  - engine: object with name, version, models, device

Error Handling
- If the engine returns non-JSON or fails, returns 502 with error detail.

Examples
- Warmup flow is proxied; see sequence diagram above for proxy behavior.

**Section sources**
- [server.ts:527-550](file://server.ts#L527-L550)
- [engine/api.py:43-56](file://engine/api.py#L43-L56)

### POST /api/engine/process
Processes a cover image provided as base64. The Express endpoint validates MIME type and size, decodes base64, and forwards a multipart/form-data request to the FastAPI engine.

Request
- Method: POST
- Path: /api/engine/process
- Content-Type: application/json
- Body fields:
  - imageBase64: string (base64-encoded image)
  - mimeType: string ("image/jpeg", "image/png", "image/webp")

Validation and Limits
- MIME types allowed: JPEG, PNG, WebP.
- Base64 length limit enforced; decoded byte size limited to 8 MB.
- Invalid or empty image data returns 400.

Forwarding to Engine
- Decoded bytes are sent as multipart/form-data with field "file" and optional "schemas_json".
- Active OCR schemas are included in schemas_json.

Response
- Status: 200 OK on success
- Body fields:
  - title, unitCode, seriesCode, dateCoverage, volumeInfo
  - suggestedCategoryPrefix, matchedCategoryId
  - rawCoverText
  - confidence: "high" | "medium" | "low"
  - confidenceReason
  - documentType (optional)
  - schemaVersion (optional)
  - typeConfidence
  - metadata: object
  - metadataSchema: array
  - reviewReasons: array
  - fieldEvidence: object
  - fieldScores: object
  - lines: array of textline objects
  - engine: object (name, version, models, device, ms, pageRotation, width, height)
  - engineRunId: number

Error Handling
- 400: invalid MIME, empty/invalid/too-large image data.
- 502: upstream non-JSON or invalid response shape.
- 504: timeout when the engine does not respond within ENGINE_REQUEST_TIMEOUT_MS.

Timeout Scenarios
- TimeoutError or AbortError yields 504 with message indicating the configured timeout.

Examples
- Integration tests assert successful processing, non-JSON upstream handling, and timeout behavior.

**Section sources**
- [server.ts:765-956](file://server.ts#L765-L956)
- [engine/api.py:59-91](file://engine/api.py#L59-L91)
- [engine/pipeline.py:62-164](file://engine/pipeline.py#L62-L164)
- [engine/preprocess.py:35-61](file://engine/preprocess.py#L35-L61)
- [engine/schema.py:40-72](file://engine/schema.py#L40-L72)
- [tests/integration/test-api-contract.test.js:277-460](file://tests/integration/test-api-contract.test.js#L277-L460)

### GET /api/engine/corpus
Returns dataset statistics including per-class counts, total documents, and correction metrics.

Request
- Method: GET
- Path: /api/engine/corpus
- Headers: None required

Response
- Status: 200 OK
- Body fields:
  - datasetPath: string
  - documents: number
  - classes: number
  - perClass: object mapping class names to counts
  - corrections: number
  - correctionsPending: number

Error Handling
- Unreadable dataset directory is treated as an empty corpus.

Examples
- Integration tests verify initial zero corrections and pending counts after a correction.

**Section sources**
- [server.ts:554-593](file://server.ts#L554-L593)
- [tests/integration/test-api-contract.test.js:219-243](file://tests/integration/test-api-contract.test.js#L219-L243)

### POST /api/engine/train
Trains the classifier using the corpus assembled from folder transcripts and corrections. Requires authorization via x-training-token header.

Request
- Method: POST
- Path: /api/engine/train
- Headers:
  - Content-Type: application/json
  - x-training-token: string (must match configured token)
- Body: Optional; dataset path is supplied by the server.

Response
- Status: 200 OK on success
- Body fields:
  - documents: number
  - classes: number
  - perClass: object
  - corrections: number
  - validation: object with accuracy and macroF1
  - datasetPath: string
  - artifacts: array of model artifact paths

Error Handling
- 403: missing or invalid training token.
- 502: upstream non-JSON or failure.
- 504: timeout during training.

Examples
- Authorization and error flows are enforced in the server implementation.

**Section sources**
- [server.ts:681-722](file://server.ts#L681-L722)
- [engine/train.py:22-76](file://engine/train.py#L22-L76)

### POST /api/engine/lexicon
Rebuilds the re-spacing lexicon from corrected values. Requires authorization via x-training-token header.

Request
- Method: POST
- Path: /api/engine/lexicon
- Headers:
  - Content-Type: application/json
  - x-training-token: string (must match configured token)
- Body: Optional; dataset path is supplied by the server.

Response
- Status: 200 OK on success
- Body fields:
  - words: number
  - added: array of new words
  - previousWords: number
  - lexiconPath: string

Error Handling
- 403: missing or invalid training token.
- 502: upstream non-JSON or failure.

Examples
- Lexicon rebuild integrates with normalization cache clearing.

**Section sources**
- [server.ts:724-747](file://server.ts#L724-L747)
- [engine/dataset.py:97-137](file://engine/dataset.py#L97-L137)

### Health Check
The FastAPI engine exposes a health endpoint providing service status, version, engine info, max dimension, dataset path, and models path.

Request
- Method: GET
- Path: /health

Response
- Status: 200 OK
- Body fields:
  - status: "ok"
  - service: "docclassifier-engine"
  - version: string
  - engine: object (name, version, models, device)
  - maxDimension: number
  - datasetPath: string
  - modelsPath: string

**Section sources**
- [engine/api.py:28-40](file://engine/api.py#L28-L40)

## Dependency Analysis
The OCR pipeline depends on preprocessing, PaddleOCR adapter, classification, extraction, confidence assessment, and schema validation. The Express layer depends on environment variables for timeout, concurrency, device, and model selection.

```mermaid
classDiagram
class ExpressServer {
+process()
+warmup()
+train()
+lexicon()
+corpus()
+config()
}
class FastAPIEngine {
+health()
+warmup()
+process()
+train()
+lexicon()
}
class Pipeline {
+process_image()
+build_result()
}
class Preprocess {
+preprocess()
+max_dimension()
}
class PaddleEngine {
+warm()
+read()
+info
}
class Schema {
+DocumentResult
+EngineModel
+TextLineModel
}
ExpressServer --> FastAPIEngine : "proxies"
FastAPIEngine --> Pipeline : "calls"
Pipeline --> Preprocess : "uses"
Pipeline --> PaddleEngine : "reads"
Pipeline --> Schema : "validates"
```

**Diagram sources**
- [server.ts:765-956](file://server.ts#L765-L956)
- [engine/api.py:28-114](file://engine/api.py#L28-L114)
- [engine/pipeline.py:62-164](file://engine/pipeline.py#L62-L164)
- [engine/preprocess.py:22-61](file://engine/preprocess.py#L22-L61)
- [engine/paddle_engine.py:115-196](file://engine/paddle_engine.py#L115-L196)
- [engine/schema.py:14-72](file://engine/schema.py#L14-L72)

**Section sources**
- [server.ts:17-42](file://server.ts#L17-L42)
- [engine/pipeline.py:1-164](file://engine/pipeline.py#L1-L164)
- [engine/paddle_engine.py:1-292](file://engine/paddle_engine.py#L1-L292)

## Performance Considerations
- Concurrency: ENGINE_CONCURRENCY controls how many covers the queue drains concurrently; default is 1 due to non-thread-safe PP-OCR session.
- Timeout: ENGINE_REQUEST_TIMEOUT_MS defaults to 120,000 ms and is bounded between 1,000 and 600,000 ms. Timeouts return 504 for process and training endpoints.
- Image sizing: maxDimension defaults to 1600 px, clamped to a minimum of 640 px to preserve accuracy while bounding detection memory.
- Model loading: PaddleOCR initialization is lazy; warmup preloads models to avoid cold-start penalties.
- MKLDNN: ENGINE_MKLDNN can enable oneDNN where supported for CPU speedups.
- Payload sizes: Base64 input is limited to ~8 MB decoded; engine upload limit is 12 MB for direct uploads.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- Unsupported MIME type: Ensure imageBase64 uses JPEG, PNG, or WebP.
- Empty or invalid base64: Validate base64 string and ensure it decodes to valid image bytes.
- Image too large: Keep decoded size under 8 MB; server rejects larger payloads.
- Upstream non-JSON: If the engine returns HTML or malformed JSON, expect 502 with error detail.
- Timeout: If the engine does not respond within ENGINE_REQUEST_TIMEOUT_MS, expect 504; retry logic should handle transient failures.
- Training disabled: Configure OCR_TRAINING_TOKEN to enable training endpoints; otherwise receive 503.
- Lexicon write errors: Filesystem permissions may prevent writing lexicon; check dataset path and permissions.

**Section sources**
- [server.ts:765-956](file://server.ts#L765-L956)
- [engine/api.py:59-114](file://engine/api.py#L59-L114)
- [engine/paddle_engine.py:150-184](file://engine/paddle_engine.py#L150-L184)

## Conclusion
The OCR engine communication endpoints provide a robust, validated interface for cover processing, configuration, warmup, corpus inspection, training, and lexicon rebuilding. The Express proxy ensures consistent error handling, timeouts, and response normalization, while the FastAPI engine enforces strict schemas and defensive parsing. Proper configuration of timeouts, concurrency, and image limits enables reliable batch workflows with clear error recovery strategies.

[No sources needed since this section summarizes without analyzing specific files]