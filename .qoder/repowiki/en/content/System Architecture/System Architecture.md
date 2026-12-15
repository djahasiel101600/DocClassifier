# System Architecture

<cite>
**Referenced Files in This Document**
- [README.md](file://README.md)
- [package.json](file://package.json)
- [server.ts](file://server.ts)
- [engine/app.py](file://engine/app.py)
- [engine/api.py](file://engine/api.py)
- [engine/pipeline.py](file://engine/pipeline.py)
- [engine/paddle_engine.py](file://engine/paddle_engine.py)
- [src/lib/stagedQueueStorage.ts](file://src/lib/stagedQueueStorage.ts)
- [src/types.ts](file://src/types.ts)
- [migrations/002-ocr-document-schemas.ts](file://migrations/002-ocr-document-schemas.ts)
- [compose.yaml](file://compose.yaml)
- [Dockerfile](file://Dockerfile)
- [Dockerfile.engine](file://Dockerfile.engine)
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
DocClassifier is a local full-stack binder registry with an OCR-driven cover reader. A records-room operator scans a binder cover, the Python engine reads printed text using PaddleOCR, deterministic rules derive filing fields, and uncertain results enter a review queue. The system has three runtime tiers:
- React frontend SPA served by Vite and consumed by the Express backend.
- Express.js API server that owns the SQLite database, uploads, schema management, correction workflow, and proxy calls to the OCR engine.
- Python FastAPI OCR engine that exposes a narrow HTTP surface for health, warmup, processing, training, and lexicon rebuild.

The design deliberately avoids language models in the read path. Recognition comes from PaddleOCR 3.x on CPU; extraction is rule-based and line geometry based. Every value is traceable through field evidence and line boxes so clerks can correct only what is uncertain.

**Section sources**
- [README.md:1-13](file://README.md#L1-L13)
- [README.md:15-52](file://README.md#L15-L52)

## Project Structure
The repository separates concerns into clear layers:
- Frontend code lives under `src`, including React components, shared types, and IndexedDB-backed staged queue storage.
- Backend logic lives in `server.ts`, migrations under `migrations`, and build configuration under `package.json` and `vite.config.ts`.
- Engine logic lives under `engine`, with FastAPI entry point, HTTP router, pipeline orchestration, OCR adapter, and supporting modules.
- Deployment uses Docker Compose with two services sharing a dataset volume and communicating over an internal network.

```mermaid
graph TB
subgraph "Frontend"
SPA["React SPA<br/>Vite build"]
Types["Shared TypeScript types"]
Queue["Staged queue storage<br/>IndexedDB"]
end
subgraph "Backend"
Express["Express API server<br/>server.ts"]
DB[("SQLite<br/>better-sqlite3")]
Migrations["Schema migrations"]
end
subgraph "Engine"
FastAPI["FastAPI app<br/>engine/app.py"]
Router["HTTP router<br/>engine/api.py"]
Pipeline["Pipeline orchestrator<br/>engine/pipeline.py"]
OCR["Paddle adapter<br/>engine/paddle_engine.py"]
end
SPA --> Express
Express --> DB
Express --> Router
Router --> Pipeline
Pipeline --> OCR
Express --> Migrations
SPA --> Types
SPA --> Queue
```

**Diagram sources**
- [server.ts:1-113](file://server.ts#L1-L113)
- [engine/app.py:1-27](file://engine/app.py#L1-L27)
- [engine/api.py:1-126](file://engine/api.py#L1-L126)
- [engine/pipeline.py:1-164](file://engine/pipeline.py#L1-L164)
- [engine/paddle_engine.py:1-292](file://engine/paddle_engine.py#L1-L292)
- [src/types.ts:1-281](file://src/types.ts#L1-L281)
- [src/lib/stagedQueueStorage.ts:1-209](file://src/lib/stagedQueueStorage.ts#L1-L209)

**Section sources**
- [package.json:1-44](file://package.json#L1-L44)
- [compose.yaml:1-108](file://compose.yaml#L1-L108)

## Core Components
- Express API server:
  - Serves static frontend assets and JSON APIs.
  - Manages SQLite schema migrations, binder CRUD, QR token generation, cover image upload, OCR schema management, corpus statistics, and engine proxy endpoints.
  - Enforces timeouts, concurrency, and input validation before calling the OCR engine.
- FastAPI OCR engine:
  - Exposes `/health`, `/warmup`, `/process`, `/train`, and `/lexicon`.
  - Validates uploads, decodes schemas, and delegates to the pipeline.
  - Returns structured results with confidence, reasons, evidence, and engine metadata.
- Pipeline:
  - Applies six ordered stages: preprocess, OCR read, lineset construction, classification, field extraction, and confidence assessment.
  - Uses an engine abstraction so tests and CI run without Paddle via `FakeEngine`.
- Staged queue:
  - Browser-side IndexedDB persistence for batch scanning state, including OCR progress, confidence, and pending QR association.

**Section sources**
- [server.ts:510-800](file://server.ts#L510-L800)
- [engine/api.py:28-126](file://engine/api.py#L28-L126)
- [engine/pipeline.py:30-164](file://engine/pipeline.py#L30-L164)
- [src/lib/stagedQueueStorage.ts:1-209](file://src/lib/stagedQueueStorage.ts#L1-L209)

## Architecture Overview
The system follows a three-tier microservice topology:
- Frontend SPA communicates with the Express API over HTTP.
- Express proxies OCR requests to the FastAPI engine and persists results and corrections.
- The engine runs locally on CPU, loads PP-OCRv5 models lazily, and returns deterministic results with full traceability.

```mermaid
sequenceDiagram
participant UI as "React SPA"
participant API as "Express API server"
participant DB as "SQLite database"
participant ENG as "FastAPI OCR engine"
participant PIPE as "Engine pipeline"
participant OCR as "Paddle adapter"
UI->>API : "POST /api/engine/process"
API->>API : "Validate image and MIME type"
API->>ENG : "POST /process (multipart)"
ENG->>PIPE : "process_image(image_bytes, schemas)"
PIPE->>OCR : "read(image)"
OCR-->>PIPE : "LineSet"
PIPE->>PIPE : "classify + extract + assess"
PIPE-->>ENG : "DocumentResult payload"
ENG-->>API : "JSON result"
API->>DB : "Persist binder, raw text, metadata"
API-->>UI : "Result with confidence, reasons, evidence"
```

**Diagram sources**
- [server.ts:764-800](file://server.ts#L764-L800)
- [engine/api.py:59-91](file://engine/api.py#L59-L91)
- [engine/pipeline.py:62-164](file://engine/pipeline.py#L62-L164)
- [engine/paddle_engine.py:200-234](file://engine/paddle_engine.py#L200-L234)

## Detailed Component Analysis

### Express API Server
Responsibilities:
- Configuration parsing and bounds checking for engine timeout, dimension, and concurrency.
- Database initialization and migration execution.
- OCR schema CRUD with versioning and active/inactive states.
- Corpus statistics and correction counting.
- Cover image upload and safe serving.
- Proxying process, train, and lexicon requests to the engine with timeouts and error mapping.

Key behaviors:
- Timeouts are clamped between 1s and 600s; invalid values throw at startup.
- Training endpoints require `x-training-token` compared with `OCR_TRAINING_TOKEN` using constant-time comparison.
- Schema updates create a new version and deactivate the previous one atomically.
- Process endpoint validates base64 size, MIME type, and forwards multipart form data to the engine.

```mermaid
flowchart TD
Start(["Request received"]) --> Validate["Validate inputs<br/>imageBase64, mimeType"]
Validate --> Valid{"Valid?"}
Valid --> |No| Error400["Return 400 with error"]
Valid --> |Yes| Encode["Encode FormData and call engine"]
Encode --> Timeout{"Timeout or network error?"}
Timeout --> |Yes| Error502["Return 502 or 504"]
Timeout --> |No| Parse["Parse JSON response"]
Parse --> Success["Return result to client"]
Error400 --> End(["End"])
Error502 --> End
Success --> End
```

**Diagram sources**
- [server.ts:17-32](file://server.ts#L17-L32)
- [server.ts:437-451](file://server.ts#L437-L451)
- [server.ts:599-679](file://server.ts#L599-L679)
- [server.ts:681-747](file://server.ts#L681-L747)
- [server.ts:764-800](file://server.ts#L764-L800)

**Section sources**
- [server.ts:1-113](file://server.ts#L1-L113)
- [server.ts:437-451](file://server.ts#L437-L451)
- [server.ts:599-679](file://server.ts#L599-L679)
- [server.ts:681-747](file://server.ts#L681-L747)
- [server.ts:764-800](file://server.ts#L764-L800)

### FastAPI OCR Engine
Responsibilities:
- Provide a minimal HTTP surface for health, warmup, processing, training, and lexicon rebuild.
- Validate uploads and optional document schemas.
- Delegate work to the pipeline and map exceptions to appropriate HTTP status codes.

Key behaviors:
- Health returns engine info, max dimension, dataset path, and models path.
- Warmup initializes the engine singleton and reports load time.
- Process enforces file suffixes, size limits, and schema payload constraints.
- Train and lexicon endpoints accept dataset paths and return structured results.

```mermaid
classDiagram
class FastAPIApp {
+"/health" health()
+"/warmup" warmup()
+"/process" process()
+"/train" train()
+"/lexicon" lexicon()
}
class Pipeline {
+get_engine() Engine
+process_image(image_bytes, document_schemas) dict
+build_result(lineset, document_schemas, engine_info, engine_ms) dict
}
class EngineContract {
<<protocol>>
+warm() void
+read(image) LineSet
+info EngineInfo
}
class FakeEngine {
+rows Sequence
+page_rotation float
+width int
+height int
+info EngineInfo
+warm() void
+read(image) LineSet
}
class PaddleEngine {
+device string
+det_model string
+rec_model string
+mkldnn bool
+last_ms int
+_load() Any
+warm() void
+info EngineInfo
+read(image) LineSet
}
FastAPIApp --> Pipeline : "delegates"
Pipeline --> EngineContract : "uses"
EngineContract <|.. FakeEngine : "implements"
EngineContract <|.. PaddleEngine : "implements"
```

**Diagram sources**
- [engine/app.py:1-27](file://engine/app.py#L1-L27)
- [engine/api.py:28-126](file://engine/api.py#L28-L126)
- [engine/pipeline.py:30-164](file://engine/pipeline.py#L30-L164)
- [engine/paddle_engine.py:67-113](file://engine/paddle_engine.py#L67-L113)
- [engine/paddle_engine.py:115-234](file://engine/paddle_engine.py#L115-L234)

**Section sources**
- [engine/app.py:1-27](file://engine/app.py#L1-L27)
- [engine/api.py:28-126](file://engine/api.py#L28-L126)

### Six-Layer Processing Pipeline
The pipeline enforces a fixed order:
1. Preprocess: decode image, handle EXIF, cap dimension, deskew.
2. Engine read: PaddleOCR predicts lines with text, score, box, and rotation.
3. Lineset: reading order, spaced and squashed views, stable line IDs.
4. Classify: squashed rules, custom keywords, linear model.
5. Extract: label adjacency and regex over both views produce fields and evidence.
6. Confidence: line scores, rule strength, spacing certainty produce overall confidence and reasons.

```mermaid
flowchart TD
In(["Image bytes"]) --> Pre["Preprocess"]
Pre --> Read["Engine read"]
Read --> Lines["Lineset"]
Lines --> Class["Classify"]
Class --> Extract["Extract fields"]
Extract --> Conf["Assess confidence"]
Conf --> Out(["DocumentResult"])
```

**Diagram sources**
- [engine/pipeline.py:1-11](file://engine/pipeline.py#L1-L11)
- [engine/pipeline.py:62-164](file://engine/pipeline.py#L62-L164)

**Section sources**
- [engine/pipeline.py:1-164](file://engine/pipeline.py#L1-L164)

### Engine Abstraction Pattern
The pipeline depends on an `Engine` protocol rather than a concrete implementation:
- `PaddleEngine` performs real OCR inference and tracks timing and device info.
- `FakeEngine` returns committed line sets from fixtures, enabling full test coverage without Paddle.
- `get_engine()` selects the implementation based on environment variables.

This separation allows:
- Deterministic testing of classification, extraction, and confidence logic.
- Safe CI runs without GPU or model downloads.
- Clear boundaries where only `paddle_engine.py` touches Paddle.

**Section sources**
- [engine/pipeline.py:30-60](file://engine/pipeline.py#L30-L60)
- [engine/paddle_engine.py:67-113](file://engine/paddle_engine.py#L67-L113)
- [engine/paddle_engine.py:115-234](file://engine/paddle_engine.py#L115-L234)

### Staged Queue Mechanism
The staged queue persists batch scanning state in the browser’s IndexedDB:
- Stores items with OCR state, confidence, reasons, evidence, and pending QR temp ID.
- Loads all items and metadata, validates structure, and restores pending QR association.
- Writes changed items and metadata atomically within transactions.
- Serializes writes to avoid concurrent IndexedDB conflicts.

This supports real-time updates during batch scanning while surviving tab reloads and providing a consistent view of queued, scanning, ready, and error states.

**Section sources**
- [src/lib/stagedQueueStorage.ts:1-209](file://src/lib/stagedQueueStorage.ts#L1-L209)
- [src/types.ts:184-220](file://src/types.ts#L184-L220)

### Data Models and Schema Versioning
OCR document schemas define detection keywords and metadata fields per document type:
- Built-in types include report and equipment categories.
- Custom types require detection keywords and cannot override built-in behavior.
- Schema updates increment version and activate the new definition atomically.

Binder rows store document type, schema version, and serialized metadata, enabling future extensibility while keeping the current read path deterministic.

**Section sources**
- [migrations/002-ocr-document-schemas.ts:1-46](file://migrations/002-ocr-document-schemas.ts#L1-L46)
- [server.ts:296-327](file://server.ts#L296-L327)
- [server.ts:333-435](file://server.ts#L333-L435)

## Dependency Analysis
Runtime dependencies and service relationships:
- Frontend depends on React, Vite, Tailwind, and shared TypeScript types.
- Backend depends on Express, better-sqlite3, dotenv, and QR utilities.
- Engine depends on FastAPI, PaddleOCR, and OpenCV libraries provided in the engine image.
- Compose defines two services connected via an external network, with persistent volumes for data, models, and lexicon.

```mermaid
graph TB
FE["Frontend bundle<br/>dist"] --> BE["Express server<br/>server.js"]
BE --> SQL[("SQLite<br/>docclassifier.db")]
BE --> ENG["FastAPI engine<br/>http://docclassifier-engine:8100"]
ENG --> PADDLE["PaddleOCR<br/>PP-OCRv5"]
ENG --> DATASET[("Dataset volume<br/>dataset")]
BE --> DATASET
ENG --> MODELS[("Engine models volume")]
ENG --> LEXICON[("Lexicon volume")]
```

**Diagram sources**
- [compose.yaml:1-108](file://compose.yaml#L1-L108)
- [Dockerfile:1-43](file://Dockerfile#L1-L43)
- [Dockerfile.engine:1-64](file://Dockerfile.engine#L1-L64)

**Section sources**
- [package.json:1-44](file://package.json#L1-L44)
- [compose.yaml:1-108](file://compose.yaml#L1-L108)

## Performance Considerations
- Engine concurrency defaults to 1 because Paddle sessions are not thread-safe; widen only when necessary.
- Request timeout is configurable but clamped to prevent extreme values.
- Model weights are baked into the engine image to avoid first-run downloads in offline environments.
- Warmup endpoint preloads models so the first scanned cover does not pay cold-start latency.
- Dataset directory is mounted into both services so corrections are visible to training without extra synchronization.

Recommendations:
- Keep `ENGINE_CONCURRENCY=1` unless profiling shows headroom.
- Use warmup before peak scanning periods.
- Monitor `/health` and `/api/engine/config` to verify device, models, and timeout settings.
- Back up volumes before upgrades; `docker compose down -v` destroys them.

**Section sources**
- [server.ts:17-42](file://server.ts#L17-L42)
- [engine/paddle_engine.py:115-184](file://engine/paddle_engine.py#L115-L184)
- [Dockerfile.engine:34-64](file://Dockerfile.engine#L34-L64)
- [compose.yaml:49-93](file://compose.yaml#L49-L93)

## Troubleshooting Guide
Common issues and resolutions:
- Engine unavailable:
  - Check `/health` from the engine container.
  - Ensure `ENGINE_URL` points to the engine service name and port.
  - Verify healthcheck start period and network connectivity.
- Non-JSON responses:
  - The Express layer returns 502 with detail when the engine responds with unexpected content.
- Training unauthorized:
  - Configure `OCR_TRAINING_TOKEN` and send it via `x-training-token`.
- Invalid schema:
  - Validation errors return 400 with descriptive messages for display name, keywords, and field definitions.
- Image upload failures:
  - Enforce JPEG, PNG, or WebP; reject empty or oversized payloads.
- Staged queue corruption:
  - IndexedDB validation rejects malformed items; clear browser storage if needed.

Operational checks:
- Confirm Docker networks and volumes exist.
- Validate that dataset directory is bind-mounted and writable.
- Inspect engine logs for Paddle import or inference errors.
- Use `/api/engine/corpus` to confirm dataset counts and pending corrections.

**Section sources**
- [server.ts:437-451](file://server.ts#L437-L451)
- [server.ts:599-679](file://server.ts#L599-L679)
- [server.ts:681-747](file://server.ts#L681-L747)
- [server.ts:764-800](file://server.ts#L764-L800)
- [engine/api.py:28-126](file://engine/api.py#L28-L126)
- [src/lib/stagedQueueStorage.ts:115-209](file://src/lib/stagedQueueStorage.ts#L115-L209)

## Conclusion
DocClassifier implements a clean three-tier architecture with explicit service boundaries and a deterministic OCR pipeline. The Express API manages persistence, validation, and orchestration, while the FastAPI engine isolates PaddleOCR and provides a narrow contract. The six-layer pipeline ensures each stage has a single responsibility, and the engine abstraction enables robust testing without external dependencies. The staged queue delivers responsive batch scanning with durable browser-side state. Together, these choices produce a reliable, auditable system suited for offline records-room deployments.