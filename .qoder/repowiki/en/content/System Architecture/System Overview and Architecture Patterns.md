# System Overview and Architecture Patterns

<cite>
**Referenced Files in This Document**
- [README.md](file://README.md)
- [server.ts](file://server.ts)
- [engine/app.py](file://engine/app.py)
- [engine/api.py](file://engine/api.py)
- [engine/pipeline.py](file://engine/pipeline.py)
- [engine/paddle_engine.py](file://engine/paddle_engine.py)
- [src/App.tsx](file://src/App.tsx)
- [src/lib/api.ts](file://src/lib/api.ts)
- [src/lib/stagedQueueStorage.ts](file://src/lib/stagedQueueStorage.ts)
- [compose.yaml](file://compose.yaml)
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
DocClassifier is a local full-stack binder registry with a native cover reader. The system uses a three-tier microservices architecture:
- React frontend SPA for scanning, review, and operations
- Express.js backend API server for persistence, orchestration, and training endpoints
- Python FastAPI OCR engine for deterministic text extraction using PaddleOCR (PP-OCRv5)

The pipeline pattern drives image preprocessing, OCR reading, classification, field extraction, confidence assessment, and result validation. Strategy pattern abstracts the OCR provider behind an Engine protocol, enabling a FakeEngine for tests and offline workflows. Repository-style database access is implemented in the Express layer using migrations and prepared statements. A staged queue mechanism persists batch items in IndexedDB to support real-time updates and resilience across page reloads.

## Project Structure
At a high level:
- Frontend lives under `src/` and communicates with the Express API via typed helpers.
- Backend lives in `server.ts`, manages SQLite migrations, routes, and calls the engine.
- Engine lives under `engine/`, exposing a narrow HTTP surface and implementing the OCR pipeline.
- Deployment is orchestrated by Docker Compose, which defines two services sharing a dataset volume.

```mermaid
graph TB
subgraph "Browser"
FE["React SPA<br/>src/App.tsx"]
end
subgraph "Express API Server"
BE["Express App<br/>server.ts"]
DB[("SQLite<br/>better-sqlite3")]
end
subgraph "Python OCR Engine"
FA["FastAPI App<br/>engine/app.py"]
API["HTTP Router<br/>engine/api.py"]
PIPE["Pipeline Orchestrator<br/>engine/pipeline.py"]
OCR["PaddleAdapter / FakeEngine<br/>engine/paddle_engine.py"]
end
FE --> BE
BE --> DB
BE --> FA
FA --> API
API --> PIPE
PIPE --> OCR
```

**Diagram sources**
- [src/App.tsx:1-328](file://src/App.tsx#L1-L328)
- [server.ts:1-800](file://server.ts#L1-L800)
- [engine/app.py:1-27](file://engine/app.py#L1-L27)
- [engine/api.py:1-126](file://engine/api.py#L1-L126)
- [engine/pipeline.py:1-164](file://engine/pipeline.py#L1-L164)
- [engine/paddle_engine.py:1-292](file://engine/paddle_engine.py#L1-L292)

**Section sources**
- [README.md:1-230](file://README.md#L1-L230)
- [compose.yaml:1-108](file://compose.yaml#L1-L108)

## Core Components
- React SPA: Renders views, orchestrates batch scanning, displays results, and persists staged items locally.
- Express API: Serves static UI, handles binder CRUD, OCR schema management, training triggers, and proxies OCR requests to the engine.
- FastAPI Engine: Provides health, warmup, process, train, and lexicon endpoints; implements the OCR pipeline and strategy abstraction.
- Staged Queue: IndexedDB-backed queue for batch items that survive reloads and supports real-time state transitions.

Key responsibilities:
- Separation of concerns: UI renders and collects input; Express validates, persists, and coordinates; Engine performs OCR and deterministic extraction.
- Service boundaries: HTTP JSON APIs between layers; shared dataset directory for corrections and corpus.
- Communication protocols: REST over HTTP with JSON payloads; file uploads via multipart for images.

**Section sources**
- [src/lib/api.ts:1-394](file://src/lib/api.ts#L1-L394)
- [server.ts:1-800](file://server.ts#L1-L800)
- [engine/api.py:1-126](file://engine/api.py#L1-L126)
- [engine/pipeline.py:1-164](file://engine/pipeline.py#L1-L164)

## Architecture Overview
The system follows a layered microservice design:
- Presentation layer (React SPA)
- Application/API layer (Express)
- Domain/processing layer (FastAPI engine)
- Persistence (SQLite on Express side; filesystem artifacts on engine side)

```mermaid
sequenceDiagram
participant U as "User"
participant FE as "React SPA"
participant BE as "Express API"
participant ENG as "FastAPI Engine"
participant OCR as "Paddle/FakeEngine"
U->>FE : Upload cover image
FE->>BE : POST /api/engine/process
BE->>ENG : POST /process (multipart)
ENG->>OCR : read(image)
OCR-->>ENG : LineSet
ENG-->>BE : DocumentResult
BE-->>FE : JSON result
FE->>FE : Update staged queue (IndexedDB)
FE->>BE : Commit batch (POST /api/binders/batch)
BE->>BE : Persist binders + logs
BE-->>FE : Created binders
```

**Diagram sources**
- [src/lib/api.ts:185-190](file://src/lib/api.ts#L185-L190)
- [server.ts:765-800](file://server.ts#L765-L800)
- [engine/api.py:59-91](file://engine/api.py#L59-L91)
- [engine/pipeline.py:62-85](file://engine/pipeline.py#L62-L85)
- [engine/paddle_engine.py:200-234](file://engine/paddle_engine.py#L200-L234)

## Detailed Component Analysis

### React Frontend SPA
Responsibilities:
- View routing and state management for binders, locations, categories, audits, labels, reports, and OCR training.
- Batch scanning workflow: capture images, call OCR, update staged queue, show review panel, commit batch.
- Local persistence of staged items through IndexedDB to ensure resilience and real-time updates.

Patterns:
- Component composition driven by active view state.
- Centralized API client with typed interfaces for all backend calls.
- Staged queue storage encapsulates IndexedDB transactions and metadata.

```mermaid
flowchart TD
Start(["Batch Scan Entry"]) --> Capture["Capture Image(s)"]
Capture --> Stage["Add to Staged Queue<br/>saveStagedQueue()"]
Stage --> OCRCall["Call OCR<br/>extractCoverOcr()"]
OCRCall --> UpdateState["Update item fields<br/>confidence, lines, evidence"]
UpdateState --> Review{"Any reviewReasons?"}
Review --> |Yes| ShowReview["Show Review Panel"]
Review --> |No| Ready["Ready for Commit"]
ShowReview --> Edit["Clerk Edits Fields"]
Edit --> Ready
Ready --> Commit["Commit Batch<br/>commitBatch()"]
Commit --> Refresh["Refresh Registry"]
```

**Diagram sources**
- [src/App.tsx:242-254](file://src/App.tsx#L242-L254)
- [src/lib/api.ts:185-190](file://src/lib/api.ts#L185-L190)
- [src/lib/stagedQueueStorage.ts:156-209](file://src/lib/stagedQueueStorage.ts#L156-L209)

**Section sources**
- [src/App.tsx:1-328](file://src/App.tsx#L1-L328)
- [src/lib/api.ts:1-394](file://src/lib/api.ts#L1-L394)
- [src/lib/stagedQueueStorage.ts:1-209](file://src/lib/stagedQueueStorage.ts#L1-L209)

### Express.js Backend API Server
Responsibilities:
- Serve static assets and UI.
- Manage SQLite database with migrations and prepared statements.
- Validate inputs, enforce tokens for training endpoints, and proxy OCR requests to the engine.
- Provide corpus statistics, schema management, binder CRUD, circulation, audits, and reports.

Patterns:
- Repository-style data access via better-sqlite3 with transactional migrations.
- Validation and authorization middleware-like functions for training endpoints.
- Proxying to the engine with timeouts and error mapping.

```mermaid
classDiagram
class ExpressServer {
+"/api/engine/config"
+"/api/engine/warmup"
+"/api/engine/corpus"
+"/api/ocr/schemas"
+"/api/engine/train"
+"/api/engine/lexicon"
+"/api/engine/process"
+"/api/binders/*"
+"/api/locations/*"
+"/api/categories/*"
+"/api/audits/*"
+"/api/reports"
}
class DatabaseAccess {
+migrations()
+preparedStatements()
+transactions()
}
class EngineProxy {
+fetch(ENGINE_URL)
+timeout(ENGINE_REQUEST_TIMEOUT_MS)
+errorMapping()
}
ExpressServer --> DatabaseAccess : "uses"
ExpressServer --> EngineProxy : "proxies"
```

**Diagram sources**
- [server.ts:1-800](file://server.ts#L1-L800)

**Section sources**
- [server.ts:1-800](file://server.ts#L1-L800)

### Python FastAPI OCR Engine
Responsibilities:
- Expose narrow HTTP endpoints: health, warmup, process, train, lexicon.
- Orchestrate the OCR pipeline: preprocess -> read -> classify -> extract -> assess -> validate.
- Abstract OCR provider via Engine protocol; provide FakeEngine for tests and offline mode.

Patterns:
- Pipeline pattern for deterministic processing steps.
- Strategy pattern for OCR engines (PaddleEngine vs FakeEngine).
- Contract-based adapter for PaddleOCR result shapes.

```mermaid
classDiagram
class Engine {
<<protocol>>
+warm() void
+read(image) LineSet
+info EngineInfo
}
class PaddleEngine {
+device string
+det_model string
+rec_model string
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
class Pipeline {
+get_engine() Engine
+process_image(bytes, schemas) dict
+build_result(lineset, schemas, info, ms) dict
}
Engine <|.. PaddleEngine
Engine <|.. FakeEngine
Pipeline --> Engine : "strategy"
```

**Diagram sources**
- [engine/paddle_engine.py:67-113](file://engine/paddle_engine.py#L67-L113)
- [engine/pipeline.py:30-85](file://engine/pipeline.py#L30-L85)

**Section sources**
- [engine/app.py:1-27](file://engine/app.py#L1-L27)
- [engine/api.py:1-126](file://engine/api.py#L1-L126)
- [engine/pipeline.py:1-164](file://engine/pipeline.py#L1-L164)
- [engine/paddle_engine.py:1-292](file://engine/paddle_engine.py#L1-L292)

### Staged Queue Mechanism
Responsibilities:
- Persist batch items and pending QR temp ID in IndexedDB.
- Ensure atomic transactions and versioned object stores.
- Serialize writes to avoid concurrent conflicts and handle blocked databases.

Patterns:
- Local-first persistence with IndexedDB.
- Transaction wrappers and request-result promises for robust async I/O.
- Validation guards for stored staged items.

```mermaid
flowchart TD
OpenDB["Open IndexedDB"] --> Load["Load Items + Metadata"]
Load --> Validate["Validate Stored Items"]
Validate --> MapItems["Map to In-Memory Map"]
MapItems --> Save["saveStagedQueue(items, pendingQrTempId)"]
Save --> Diff["Compute Changed/Removed/MetadataChanged"]
Diff --> WriteTx["Write Transaction"]
WriteTx --> UpdateCache["Update persisted cache"]
```

**Diagram sources**
- [src/lib/stagedQueueStorage.ts:24-80](file://src/lib/stagedQueueStorage.ts#L24-L80)
- [src/lib/stagedQueueStorage.ts:115-154](file://src/lib/stagedQueueStorage.ts#L115-L154)
- [src/lib/stagedQueueStorage.ts:156-209](file://src/lib/stagedQueueStorage.ts#L156-L209)

**Section sources**
- [src/lib/stagedQueueStorage.ts:1-209](file://src/lib/stagedQueueStorage.ts#L1-L209)

## Dependency Analysis
Service dependencies and communication:
- Frontend depends on Express API for all data and OCR operations.
- Express depends on SQLite for persistence and on FastAPI engine for OCR and training.
- Engine depends on PaddleOCR or FakeEngine based on environment configuration.
- Shared dataset directory enables correction round-trip between Express and engine.

```mermaid
graph LR
FE["Frontend"] --> BE["Express API"]
BE --> DB[("SQLite")]
BE --> ENG["FastAPI Engine"]
ENG --> OCR["Paddle/FakeEngine"]
BE -.shared dataset.-> ENG
```

**Diagram sources**
- [compose.yaml:1-108](file://compose.yaml#L1-L108)
- [server.ts:1-800](file://server.ts#L1-L800)
- [engine/api.py:1-126](file://engine/api.py#L1-L126)

**Section sources**
- [compose.yaml:1-108](file://compose.yaml#L1-L108)
- [server.ts:1-800](file://server.ts#L1-L800)
- [engine/api.py:1-126](file://engine/api.py#L1-L126)

## Performance Considerations
- Engine concurrency is bounded to protect thread-unsafe Paddle sessions; default is 1, configurable up to 4.
- Warmup endpoint preloads models to avoid cold-start latency on first scan.
- Request timeouts are enforced on Express-to-engine calls to prevent hanging.
- Model weights are baked into the engine image to avoid network dependency at runtime.
- Dataset scans for corpus stats are done on demand to keep no second source of truth.

Recommendations:
- Tune ENGINE_CONCURRENCY based on CPU capacity.
- Use warmup before peak scanning periods.
- Monitor ENGINE_REQUEST_TIMEOUT_MS for long-running training tasks.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and strategies:
- Engine unavailable: Express returns 502/504 with mapped errors; check ENGINE_URL and health endpoint.
- Invalid image format or size: Both Express and Engine validate MIME types and sizes; return 400/413.
- Training disabled: OCR_TRAINING_TOKEN must be configured; otherwise training endpoints return 503.
- Staged queue blocked: IndexedDB may be blocked by another tab; error messages guide recovery.

Actions:
- Verify engine health via `/health`.
- Ensure OCR_TRAINING_TOKEN is set for training endpoints.
- Check dataset path and permissions for corrections.jsonl.
- Inspect browser console for IndexedDB errors and retry after closing conflicting tabs.

**Section sources**
- [server.ts:437-451](file://server.ts#L437-L451)
- [engine/api.py:28-56](file://engine/api.py#L28-L56)
- [src/lib/stagedQueueStorage.ts:24-80](file://src/lib/stagedQueueStorage.ts#L24-L80)

## Conclusion
DocClassifier’s three-tier architecture cleanly separates presentation, application logic, and OCR processing. The pipeline pattern ensures deterministic, traceable extraction, while the strategy pattern allows flexible OCR providers. Repository-style database access centralizes persistence logic. The staged queue provides resilient, real-time batch processing. Together, these patterns deliver a robust, maintainable system for binder registration and OCR-assisted filing.

[No sources needed since this section summarizes without analyzing specific files]