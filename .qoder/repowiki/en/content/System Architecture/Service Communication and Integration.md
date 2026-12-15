# Service Communication and Integration

<cite>
**Referenced Files in This Document**
- [server.ts](file://server.ts)
- [src/lib/api.ts](file://src/lib/api.ts)
- [engine/app.py](file://engine/app.py)
- [engine/api.py](file://engine/api.py)
- [engine/schema.py](file://engine/schema.py)
- [compose.yaml](file://compose.yaml)
- [README.md](file://README.md)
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
This document explains how the DocClassifier system communicates across services:
- Frontend to backend HTTP REST API contracts
- Backend to OCR engine communication
- Request/response schemas
- API client library implementation
- Error handling, retry strategies, timeouts, authentication, rate limiting considerations, monitoring, debugging techniques, and performance optimization for cross-service interactions

The system has two runtime services:
- A Node/Express backend that exposes the public API and proxies OCR workloads to a Python FastAPI OCR engine
- A Python FastAPI OCR engine that performs image processing and classification using PP-OCRv5

## Project Structure
At a high level:
- The Express server defines all public endpoints, validates input, persists data, and calls the OCR engine over HTTP
- The frontend uses a typed API client library to call these endpoints
- The OCR engine exposes a narrow HTTP surface with health, warmup, process, train, and lexicon endpoints
- Docker Compose orchestrates both services on an internal network with health checks and shared volumes

```mermaid
graph TB
subgraph "Browser"
UI["Frontend UI"]
end
subgraph "Node Backend (Express)"
BE["Express Server<br/>REST API + DB + OCR proxy"]
end
subgraph "Python Engine (FastAPI)"
FE["FastAPI Router<br/>Health / Warmup / Process / Train / Lexicon"]
end
UI --> BE
BE --> FE
```

**Diagram sources**
- [server.ts:510-956](file://server.ts#L510-L956)
- [engine/app.py:1-27](file://engine/app.py#L1-L27)
- [engine/api.py:22-126](file://engine/api.py#L22-L126)

**Section sources**
- [server.ts:1-120](file://server.ts#L1-L120)
- [engine/app.py:1-27](file://engine/app.py#L1-L27)
- [compose.yaml:1-108](file://compose.yaml#L1-L108)

## Core Components
- Express backend:
  - Public REST API for binders, categories, locations, audits, reports, stickers, OCR schemas, and engine orchestration
  - OCR proxy endpoint that forwards images and active schemas to the engine, validates responses, records runs, and maps results
  - Timeouts, token-based authorization for training endpoints, and robust error mapping
- Frontend API client:
  - Typed wrappers around every backend endpoint
  - Centralized request helper that normalizes headers and throws on non-OK responses
- OCR engine:
  - Narrow HTTP contract with Pydantic response validation
  - Health probe, model warmup, image processing, classifier training, and lexicon rebuild

Key configuration and environment variables are defined in compose and documented in README.

**Section sources**
- [server.ts:510-956](file://server.ts#L510-L956)
- [src/lib/api.ts:17-394](file://src/lib/api.ts#L17-L394)
- [engine/api.py:22-126](file://engine/api.py#L22-L126)
- [engine/schema.py:1-72](file://engine/schema.py#L1-L72)
- [compose.yaml:11-23](file://compose.yaml#L11-L23)
- [README.md:209-229](file://README.md#L209-L229)

## Architecture Overview
The primary inter-service flow is the cover OCR pipeline:
- Frontend calls backend POST /api/engine/process with base64 image and MIME type
- Backend validates input, builds multipart form with active OCR schemas, and calls engine POST /process
- Engine processes image, returns structured extraction result
- Backend validates confidence, matches category, records engine run, and returns normalized result

```mermaid
sequenceDiagram
participant Client as "Frontend"
participant Backend as "Express Server"
participant Engine as "FastAPI Engine"
Client->>Backend : POST /api/engine/process {imageBase64, mimeType}
Backend->>Backend : Validate input & size limits
Backend->>Engine : POST /process (multipart file + schemas_json)
Engine-->>Backend : DocumentResult (fields, metadata, lines, engine info)
Backend->>Backend : Validate confidence, match category, record engine_run
Backend-->>Client : OcrExtractionResult
```

**Diagram sources**
- [server.ts:765-956](file://server.ts#L765-L956)
- [engine/api.py:59-91](file://engine/api.py#L59-L91)
- [engine/schema.py:40-72](file://engine/schema.py#L40-L72)

## Detailed Component Analysis

### Frontend API Client Library
Responsibilities:
- Provide strongly-typed methods for every backend endpoint
- Normalize Content-Type header and throw on non-OK responses
- Wrap sensitive operations with token headers where required

Key patterns:
- Central request helper enforces JSON content type and error propagation
- Methods like extractCoverOcr, trainOcrClassifier, saveOcrDocumentSchema pass tokens via x-training-token when needed
- Query parameters are built safely for list endpoints

```mermaid
flowchart TD
Start(["Client Call"]) --> BuildHeaders["Set Content-Type: application/json"]
BuildHeaders --> Fetch["fetch(url, options)"]
Fetch --> Parse["Parse JSON body"]
Parse --> Ok{"res.ok?"}
Ok -- "No" --> Throw["Throw Error from data.error or status"]
Ok -- "Yes" --> Return["Return typed payload"]
```

**Diagram sources**
- [src/lib/api.ts:17-30](file://src/lib/api.ts#L17-L30)
- [src/lib/api.ts:96-394](file://src/lib/api.ts#L96-L394)

**Section sources**
- [src/lib/api.ts:17-30](file://src/lib/api.ts#L17-L30)
- [src/lib/api.ts:96-394](file://src/lib/api.ts#L96-L394)

### Backend-to-Engine Communication
Patterns:
- All engine calls use AbortSignal.timeout(ENGINE_REQUEST_TIMEOUT_MS)
- Non-JSON responses are caught and mapped to 502 with detail
- HTTP status codes from the engine are proxied appropriately; 4xx are forwarded, 5xx become 502
- Training and lexicon endpoints require x-training-token authorization

Timeouts and errors:
- TimeoutError or AbortError yields 504 with a user-friendly message
- Other fetch failures yield 502 with descriptive error

```mermaid
flowchart TD
Enter(["POST /api/engine/process"]) --> Validate["Validate imageBase64 & mimeType"]
Validate --> BuildForm["Build FormData with file + schemas_json"]
BuildForm --> CallEngine["fetch(ENGINE_URL + '/process', timeout)"]
CallEngine --> RespText["Read text response"]
RespText --> Parse{"JSON parse ok?"}
Parse -- "No" --> E502a["502 non-JSON response"]
Parse -- "Yes" --> CheckStatus{"engineResponse.ok?"}
CheckStatus -- "No" --> MapErr["Map detail/error -> 4xx or 502"]
CheckStatus -- "Yes" --> ValidateConfidence["Validate confidence value"]
ValidateConfidence --> RecordRun["Insert engine_runs row"]
RecordRun --> Return["Return normalized OcrExtractionResult"]
```

**Diagram sources**
- [server.ts:765-956](file://server.ts#L765-L956)

**Section sources**
- [server.ts:17-35](file://server.ts#L17-L35)
- [server.ts:526-550](file://server.ts#L526-L550)
- [server.ts:681-747](file://server.ts#L681-L747)
- [server.ts:765-956](file://server.ts#L765-L956)

### OCR Engine HTTP Surface
Endpoints:
- GET /health: service info, engine details, dataset path, models path
- POST /warmup: load models once to avoid cold start penalty
- POST /process: accept image upload and optional schemas_json, return DocumentResult
- POST /train: retrain classifier over corpus plus corrections
- POST /lexicon: rebuild vocabulary from corrected values

Validation:
- Strict Pydantic schema forbids extra fields to fail loudly on mismatches
- Upload size limits and allowed suffixes enforced
- Schemas payload size limit and JSON validation

```mermaid
classDiagram
class TextLineModel {
+int id
+string text
+float score
+int[] box
+float rotation
}
class EngineModel {
+string name
+string version
+string[] models
+string device
+int ms
+float pageRotation
+int width
+int height
}
class DocumentResult {
+string title
+string unitCode
+string seriesCode
+string dateCoverage
+string volumeInfo
+string suggestedCategoryPrefix
+int matchedCategoryId
+string rawCoverText
+string confidence
+string confidenceReason
+string documentType
+float typeConfidence
+int schemaVersion
+dict~string,string~ metadata
+dict[] metadataSchema
+string[] reviewReasons
+dict~string,dict~ fieldEvidence
+dict~string,string~ fieldScores
+TextLineModel[] lines
+EngineModel engine
}
DocumentResult --> TextLineModel : "contains"
DocumentResult --> EngineModel : "contains"
```

**Diagram sources**
- [engine/schema.py:14-72](file://engine/schema.py#L14-L72)

**Section sources**
- [engine/api.py:22-126](file://engine/api.py#L22-L126)
- [engine/schema.py:1-72](file://engine/schema.py#L1-L72)

### Authentication and Authorization
- Training-related endpoints require a token passed in header x-training-token
- Backend compares against configured OCR_TRAINING_TOKEN using timing-safe comparison
- If token not configured, endpoints respond 503 indicating training changes are disabled

Scope:
- Applies to OCR schema create/update, training, and lexicon rebuild
- Not applied to read-only endpoints or standard OCR processing

**Section sources**
- [server.ts:437-451](file://server.ts#L437-L451)
- [server.ts:599-679](file://server.ts#L599-L679)
- [server.ts:681-747](file://server.ts#L681-L747)
- [src/lib/api.ts:109-159](file://src/lib/api.ts#L109-L159)

### Request and Response Schemas
- Engine response contract is strictly validated by Pydantic models
- Backend expects specific fields such as confidence, documentType, metadata, lines, and engine info
- Frontend types mirror backend payloads for strong typing

Key response elements:
- Title, unit code, series code, date coverage, volume info
- Confidence levels: high, medium, low
- Metadata and metadata schema per document type
- Review reasons, field evidence, field scores, recognized lines
- Engine info including timing and dimensions

**Section sources**
- [engine/schema.py:40-72](file://engine/schema.py#L40-L72)
- [server.ts:842-944](file://server.ts#L842-L944)
- [src/lib/api.ts:138-162](file://src/lib/api.ts#L138-L162)

### Error Handling Strategies
- Input validation errors return 400 with descriptive messages
- Unsupported formats or oversized payloads return 400/413/415 as appropriate
- Engine non-JSON or invalid response returns 502
- Engine HTTP errors map 4xx directly and 5xx to 502
- Timeouts return 504 with clear messaging
- Database and filesystem errors are wrapped and surfaced consistently

Retry behavior:
- No automatic retries are implemented at the client or server layer
- Clients should implement retries with backoff for transient failures if needed

**Section sources**
- [server.ts:526-550](file://server.ts#L526-L550)
- [server.ts:681-747](file://server.ts#L681-L747)
- [server.ts:765-956](file://server.ts#L765-L956)
- [engine/api.py:59-91](file://engine/api.py#L59-L91)

### Retry Mechanisms and Timeouts
- Per-call timeout is enforced via AbortSignal.timeout(ENGINE_REQUEST_TIMEOUT_MS)
- Default timeout is 120 seconds, clamped between 1 second and 600 seconds
- Tests assert timeout behavior returns 504 with a message referencing the configured timeout
- No retry logic is present; clients must implement retry policies if desired

**Section sources**
- [server.ts:17-35](file://server.ts#L17-L35)
- [server.ts:765-956](file://server.ts#L765-L956)
- [tests/integration/test-api-contract.test.js:445-460](file://tests/integration/test-api-contract.test.js#L445-L460)

### Rate Limiting Considerations
- No explicit rate limiting middleware is present
- Practical limits exist via:
  - Image size constraints (client-side ~8 MB, engine-side ~12 MB)
  - Batch duplicate check capped at 500 items
  - Sticker reservation batch capped at 250
  - Concurrency limited by ENGINE_CONCURRENCY (default 1)
- For production deployments behind a reverse proxy, add rate limiting at the edge

**Section sources**
- [server.ts:765-956](file://server.ts#L765-L956)
- [server.ts:1235-1403](file://server.ts#L1235-L1403)
- [server.ts:1155-1195](file://server.ts#L1155-L1195)
- [engine/api.py:24-26](file://engine/api.py#L24-L26)

### Monitoring Approaches
- Engine health endpoint provides service status, version, engine info, max dimension, dataset path, and models path
- Backend exposes engine config and corpus summary for operational visibility
- Engine runs table records timing, image dimensions, line counts, and review reasons for post-processing
- Docker Compose includes health checks for both services

Operational tips:
- Use GET /api/engine/config to report engine settings to the UI before model load
- Monitor engine_runs for latency and failure trends
- Track corrections.jsonl pending count to gauge learning loop backlog

**Section sources**
- [engine/api.py:28-40](file://engine/api.py#L28-L40)
- [server.ts:515-524](file://server.ts#L515-L524)
- [server.ts:554-593](file://server.ts#L554-L593)
- [server.ts:897-920](file://server.ts#L897-L920)
- [compose.yaml:38-47](file://compose.yaml#L38-L47)
- [compose.yaml:82-92](file://compose.yaml#L82-L92)

### Debugging Techniques for Cross-Service Issues
- Verify engine health first via GET /health
- Confirm backend can reach engine by checking ENGINE_URL and network connectivity
- Inspect engine_runs rows for timing, image dimensions, and raw text correlation
- Use the engine view to inspect dataset path, classes, and pending corrections
- Enable FakeEngine mode for deterministic tests without Paddle
- Use integration tests to validate timeout and non-JSON error paths

**Section sources**
- [engine/api.py:28-40](file://engine/api.py#L28-L40)
- [server.ts:554-593](file://server.ts#L554-L593)
- [server.ts:897-920](file://server.ts#L897-L920)
- [README.md:83-94](file://README.md#L83-L94)
- [tests/integration/test-api-contract.test.js:445-460](file://tests/integration/test-api-contract.test.js#L445-L460)

### Performance Optimization Strategies
- Preload models with POST /api/engine/warmup to avoid cold start penalties
- Tune ENGINE_MAX_DIMENSION to balance accuracy and throughput
- Keep ENGINE_CONCURRENCY at 1 unless explicitly widened; Paddle sessions are not thread-safe
- Cap image sizes and schema payload sizes to prevent large transfers
- Use batch endpoints judiciously; duplicate check and sticker reservation have caps
- Monitor engine_runs.ms to identify slow reads and adjust preprocessing or models

**Section sources**
- [server.ts:17-42](file://server.ts#L17-L42)
- [server.ts:526-550](file://server.ts#L526-L550)
- [engine/api.py:24-26](file://engine/api.py#L24-L26)
- [README.md:209-229](file://README.md#L209-L229)

## Dependency Analysis
Inter-service dependencies:
- Frontend depends on backend REST API
- Backend depends on:
  - SQLite database for persistence
  - OCR engine over HTTP
  - Filesystem for covers and dataset/corrections.jsonl
- OCR engine depends on:
  - Local PP-OCR models
  - Dataset directory for training inputs
  - Lexicon path for vocabulary updates

```mermaid
graph LR
FE["Frontend"] --> BE["Backend (Express)"]
BE --> DB[("SQLite")]
BE --> FS["Filesystem<br/>covers + dataset"]
BE --> ENG["Engine (FastAPI)"]
ENG --> MODELS["PP-OCR Models"]
ENG --> DATASET["Dataset Directory"]
```

**Diagram sources**
- [server.ts:74-113](file://server.ts#L74-L113)
- [server.ts:51-64](file://server.ts#L51-L64)
- [engine/api.py:116-126](file://engine/api.py#L116-L126)

**Section sources**
- [server.ts:74-113](file://server.ts#L74-L113)
- [engine/api.py:116-126](file://engine/api.py#L116-L126)

## Performance Considerations
- Use warmup to preload models and reduce first-request latency
- Configure ENGINE_REQUEST_TIMEOUT_MS appropriately for expected processing time
- Avoid excessively large images; enforce size limits on both sides
- Keep ENGINE_CONCURRENCY conservative unless you have proven thread-safety
- Monitor engine_runs for latency spikes and investigate root causes (image size, model, preprocessing)
- Use batch endpoints efficiently and respect their caps

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- Engine unreachable:
  - Check ENGINE_URL and network connectivity
  - Verify engine health endpoint responds
- Non-JSON engine response:
  - Backend returns 502 with detail; inspect engine logs
- Timeout errors:
  - Backend returns 504; increase ENGINE_REQUEST_TIMEOUT_MS if legitimate
- Unauthorized training requests:
  - Ensure OCR_TRAINING_TOKEN is set and x-training-token header is included
- Large uploads rejected:
  - Enforce size limits; client should compress or resize images
- Duplicate detection false positives:
  - Adjust normalization and thresholds; verify title/date normalization logic

**Section sources**
- [server.ts:526-550](file://server.ts#L526-L550)
- [server.ts:681-747](file://server.ts#L681-L747)
- [server.ts:765-956](file://server.ts#L765-L956)
- [engine/api.py:59-91](file://engine/api.py#L59-L91)
- [tests/integration/test-api-contract.test.js:445-460](file://tests/integration/test-api-contract.test.js#L445-L460)

## Conclusion
DocClassifier’s inter-service communication follows a clean separation of concerns:
- The frontend interacts with a stable, typed backend API
- The backend handles validation, persistence, and safe proxying to the OCR engine
- The OCR engine exposes a minimal, strictly validated HTTP surface
- Timeouts, error mapping, and token-based authorization provide robustness
- Operational visibility is provided through health, config, corpus, and engine runs

For production hardening, consider adding:
- Client-side retry with exponential backoff for transient failures
- Edge-level rate limiting and request quotas
- Distributed tracing and metrics collection across services
- Circuit breakers for downstream engine calls

[No sources needed since this section summarizes without analyzing specific files]