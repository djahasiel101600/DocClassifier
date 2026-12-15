# PaddleOCR Integration

<cite>
**Referenced Files in This Document**
- [paddle_engine.py](file://engine/paddle_engine.py)
- [app.py](file://engine/app.py)
- [README.md](file://README.md)
- [Dockerfile.engine](file://Dockerfile.engine)
- [compose.yaml](file://compose.yaml)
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
This document explains the PaddleOCR integration layer used by the DocClassifier extraction engine to perform text recognition with PP-OCRv5 models. It covers lazy model loading, configuration through constructor arguments and environment variables, device selection, orientation classification, the Engine protocol, error handling, performance tuning including MKLDNN acceleration, initialization examples, version compatibility, model downloading, and troubleshooting for installation and runtime failures.

## Project Structure
The OCR integration is isolated in a single adapter module so that the rest of the pipeline can be tested without Paddle or model downloads. The FastAPI entry point loads environment variables before building the engine singleton, while Docker and Compose define deployment defaults and health checks.

```mermaid
graph TB
subgraph "Engine Service"
APP["FastAPI app<br/>engine/app.py"]
API["Router / endpoints"]
ENGINE["PaddleEngine<br/>engine/paddle_engine.py"]
LINES["LineSet consumer"]
end
subgraph "Runtime"
ENV["Environment variables<br/>ENGINE_*"]
PADDLE["PaddleOCR + PP-OCRv5 models"]
CACHE["Model cache<br/>PADDLE_PDX_CACHE_HOME"]
end
APP --> API
API --> ENGINE
ENGINE --> LINES
ENGINE --> PADDLE
PADDLE --> CACHE
ENV --> ENGINE
```

**Diagram sources**
- [app.py:1-27](file://engine/app.py#L1-L27)
- [paddle_engine.py:115-234](file://engine/paddle_engine.py#L115-L234)
- [Dockerfile.engine:1-64](file://Dockerfile.engine#L1-L64)
- [compose.yaml:49-92](file://compose.yaml#L49-L92)

**Section sources**
- [app.py:1-27](file://engine/app.py#L1-L27)
- [paddle_engine.py:1-292](file://engine/paddle_engine.py#L1-L292)
- [Dockerfile.engine:1-64](file://Dockerfile.engine#L1-L64)
- [compose.yaml:1-108](file://compose.yaml#L1-L108)

## Core Components
- PaddleEngine: Lazy PP-OCRv5 reader implementing the Engine protocol.
- Engine protocol: Defines warm(), read(image), and info for pluggable engines.
- FakeEngine: Deterministic test double returning LineSet rows without Paddle.
- EngineInfo: Immutable metadata about name, version, models, and device.
- Error types: EngineError and EngineContractError for import, initialization, inference, and result-shape issues.

Key responsibilities:
- Defer importing PaddleOCR until first use.
- Resolve device, detection/recognition models, and MKLDNN from parameters or environment.
- Enable document and textline orientation classification.
- Normalize PaddleOCR results into LineSet rows with confidence and polygons.
- Report rotation detected by the document-orientation classifier.

**Section sources**
- [paddle_engine.py:33-76](file://engine/paddle_engine.py#L33-L76)
- [paddle_engine.py:78-113](file://engine/paddle_engine.py#L78-L113)
- [paddle_engine.py:115-234](file://engine/paddle_engine.py#L115-L234)

## Architecture Overview
The engine service exposes an HTTP API. The Node application calls it over HTTP. On the Python side, the FastAPI app loads environment variables and includes routers; the router constructs the PaddleEngine, which lazily imports PaddleOCR and builds sessions on first use. Inference returns a LineSet consumed by downstream rule-based layers.

```mermaid
sequenceDiagram
participant Client as "Client"
participant App as "FastAPI app<br/>engine/app.py"
participant Router as "Engine router"
participant Engine as "PaddleEngine<br/>engine/paddle_engine.py"
participant Paddle as "PaddleOCR"
participant Models as "PP-OCRv5 weights"
Client->>App : Request
App->>Router : Include router after env load
Router->>Engine : Construct with ENGINE_* values
Router->>Engine : warm()
Engine->>Paddle : Import + PaddleOCR(...)
Paddle->>Models : Load from cache
Router->>Engine : read(image)
Engine->>Paddle : predict(input=image)
Paddle-->>Engine : Results
Engine-->>Router : LineSet(rows, rotation)
Router-->>Client : Response
```

**Diagram sources**
- [app.py:1-27](file://engine/app.py#L1-L27)
- [paddle_engine.py:115-234](file://engine/paddle_engine.py#L115-L234)
- [Dockerfile.engine:39-50](file://Dockerfile.engine#L39-L50)

## Detailed Component Analysis

### PaddleEngine lifecycle and lazy loading
- Lazy import: PaddleOCR is imported inside _load(), avoiding startup cost when only health endpoints are called.
- Version discovery: Package metadata is read without importing Paddle; the runtime version is updated after import.
- Session construction: PaddleOCR is instantiated once and cached in self._ocr.
- Warm-up: warm() triggers _load() so the first real request does not pay the cold start.

```mermaid
flowchart TD
Start(["Engine.__init__"]) --> ReadEnv["Read ENGINE_DEVICE,<br/>ENGINE_DET_MODEL,<br/>ENGINE_REC_MODEL,<br/>ENGINE_MKLDNN"]
ReadEnv --> Store["Store config and default versions"]
Store --> CallWarm{"warm() called?"}
CallWarm --> |No| Idle["Idle until read()"]
CallWarm --> |Yes| Load["_load(): import paddleocr"]
Load --> Build["Build PaddleOCR(session)<br/>models + device + mkldnn"]
Build --> Cache["Cache session in self._ocr"]
Cache --> Ready(["Ready for read()"])
Idle --> ReadCall["read(image)"]
ReadCall --> Load
```

**Diagram sources**
- [paddle_engine.py:115-196](file://engine/paddle_engine.py#L115-L196)

**Section sources**
- [paddle_engine.py:115-196](file://engine/paddle_engine.py#L115-L196)

### Configuration options and environment variables
- Device selection:
  - Constructor parameter: device
  - Environment: ENGINE_DEVICE (default cpu)
- Model selection:
  - Constructor parameters: det_model, rec_model
  - Environment: ENGINE_DET_MODEL (default PP-OCRv5_mobile_det), ENGINE_REC_MODEL (default PP-OCRv5_mobile_rec)
- Orientation classification:
  - use_doc_orientation_classify=True
  - use_textline_orientation=True
  - use_doc_unwarping=False
- MKLDNN acceleration:
  - enable_mkldnn controlled by ENGINE_MKLDNN (off by default due to known incompatibility on some CPU builds)

Defaults and precedence:
- Explicit constructor arguments override environment variables.
- Environment variables override built-in defaults.

Deployment defaults:
- Dockerfile sets ENGINE_DEVICE=cpu and PADDLE_PDX_CACHE_HOME for the unprivileged user.
- compose.yaml passes ENGINE_DET_MODEL and ENGINE_REC_MODEL to both services.

**Section sources**
- [paddle_engine.py:126-146](file://engine/paddle_engine.py#L126-L146)
- [paddle_engine.py:161-184](file://engine/paddle_engine.py#L161-L184)
- [Dockerfile.engine:10-15](file://Dockerfile.engine#L10-L15)
- [compose.yaml:20-22](file://compose.yaml#L20-L22)
- [compose.yaml:57-66](file://compose.yaml#L57-L66)

### Orientation classification features
- Document orientation:
  - Enabled via use_doc_orientation_classify=True.
  - Page rotation is extracted from the payload if present.
- Textline orientation:
  - Enabled via use_textline_orientation=True.
- Rotation extraction:
  - The adapter searches multiple keys for angle/rotation and returns the first numeric value found.

```mermaid
flowchart TD
Payload["PaddleOCR payload"] --> SearchKeys["Search 'doc_preprocessor_res',<br/>'doc_preprocessor', 'preprocessor'"]
SearchKeys --> AngleKeys["Look for 'angle', 'rotate_angle', 'rotation'"]
AngleKeys --> Found{"Numeric angle found?"}
Found --> |Yes| ReturnAngle["Return page_rotation"]
Found --> |No| Zero["Return 0.0"]
```

**Diagram sources**
- [paddle_engine.py:282-291](file://engine/paddle_engine.py#L282-L291)

**Section sources**
- [paddle_engine.py:161-178](file://engine/paddle_engine.py#L161-L178)
- [paddle_engine.py:211-214](file://engine/paddle_engine.py#L211-L214)
- [paddle_engine.py:282-291](file://engine/paddle_engine.py#L282-L291)

### Engine protocol implementation
The Engine protocol defines:
- warm(): pre-initialize the underlying OCR session.
- read(image): run inference and return a LineSet.
- info: return EngineInfo with name, version, models, and device.

Two implementations exist:
- PaddleEngine: production implementation using PaddleOCR.
- FakeEngine: deterministic test double returning committed rows and supporting review geometry.

```mermaid
classDiagram
class Engine {
<<protocol>>
+warm() void
+read(image) LineSet
+info EngineInfo
}
class PaddleEngine {
-device str
-det_model str
-rec_model str
-use_doc_orientation bool
-use_textline_orientation bool
-mkldnn bool
-_ocr Any
-_version str
-last_ms int
+warm() void
+read(image) LineSet
+info EngineInfo
-_load() Any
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
class EngineInfo {
+name str
+version str
+models tuple
+device str
+as_dict() dict
}
Engine <|.. PaddleEngine
Engine <|.. FakeEngine
PaddleEngine --> EngineInfo : "returns"
FakeEngine --> EngineInfo : "returns"
```

**Diagram sources**
- [paddle_engine.py:51-76](file://engine/paddle_engine.py#L51-L76)
- [paddle_engine.py:78-113](file://engine/paddle_engine.py#L78-L113)
- [paddle_engine.py:115-196](file://engine/paddle_engine.py#L115-L196)

**Section sources**
- [paddle_engine.py:51-76](file://engine/paddle_engine.py#L51-L76)
- [paddle_engine.py:78-113](file://engine/paddle_engine.py#L78-L113)
- [paddle_engine.py:115-196](file://engine/paddle_engine.py#L115-L196)

### Inference flow and result normalization
- Predict: call ocr.predict(input=image).
- Result shape: normalize list/tuple/single result, then extract the payload mapping.
- Fields:
  - rec_texts: recognized strings
  - rec_scores: per-line confidence
  - rec_polys or dt_polys: bounding polygons
- Rotation:
  - Extract page_rotation from the payload if available.
- Output:
  - Build LineSet rows with text, score, polygon, width, height, and page_rotation.

```mermaid
flowchart TD
Start(["read(image)"]) --> Load["_load() ensures session exists"]
Load --> Predict["ocr.predict(input=image)"]
Predict --> Normalize["Normalize results to list"]
Normalize --> Iterate["For each result"]
Iterate --> Payload["Extract payload mapping"]
Payload --> Rotation["Extract page_rotation if present"]
Payload --> Fields["Get rec_texts, rec_scores, rec_polys/dt_polys"]
Fields --> Rows["Append (text, score, polygon) rows"]
Rows --> Build["Build LineSet(width, height, page_rotation)"]
Build --> End(["Return LineSet"])
```

**Diagram sources**
- [paddle_engine.py:200-234](file://engine/paddle_engine.py#L200-L234)
- [paddle_engine.py:240-291](file://engine/paddle_engine.py#L240-L291)

**Section sources**
- [paddle_engine.py:200-234](file://engine/paddle_engine.py#L200-L234)
- [paddle_engine.py:240-291](file://engine/paddle_engine.py#L240-L291)

### Error handling strategies
- Import failure:
  - Raises EngineError with details when paddleocr cannot be imported.
- Initialization failure:
  - Raises EngineError with model names and device context.
- Inference failure:
  - Raises EngineError wrapping the underlying exception.
- Contract mismatch:
  - Raises EngineContractError when the result lacks expected keys such as rec_texts.

These errors propagate to the API layer and are surfaced as non-fatal responses rather than process crashes.

**Section sources**
- [paddle_engine.py:33-49](file://engine/paddle_engine.py#L33-L49)
- [paddle_engine.py:150-184](file://engine/paddle_engine.py#L150-L184)
- [paddle_engine.py:200-222](file://engine/paddle_engine.py#L200-L222)

### Performance optimization techniques
- Lazy loading:
  - Avoids import and model materialization until needed.
- Concurrency control:
  - ENGINE_CONCURRENCY limits concurrent reads because Paddle sessions are not thread-safe.
- Image sizing:
  - ENGINE_MAX_DIMENSION caps input size to balance accuracy and speed.
- MKLDNN acceleration:
  - enable_mkldnn is off by default due to known incompatibility on some CPU builds.
  - Set ENGINE_MKLDNN=1 where oneDNN is healthy to recover speed.
- Health check grace period:
  - Docker HEALTHCHECK and compose healthchecks allow ~30–45 seconds for session build.

**Section sources**
- [paddle_engine.py:115-146](file://engine/paddle_engine.py#L115-L146)
- [paddle_engine.py:161-184](file://engine/paddle_engine.py#L161-L184)
- [Dockerfile.engine:58-61](file://Dockerfile.engine#L58-L61)
- [compose.yaml:82-92](file://compose.yaml#L82-L92)

## Dependency Analysis
The integration depends on:
- FastAPI app bootstrap and environment loading.
- PaddleOCR package and its PP-OCRv5 models.
- Model cache location configured at build time.

```mermaid
graph LR
APP["engine/app.py"] --> ROUTER["engine/api.py"]
ROUTER --> ENGINE["engine/paddle_engine.py"]
ENGINE --> PADDLE["paddleocr"]
PADDLE --> MODELS["PP-OCRv5 weights"]
MODELS --> CACHE["PADDLE_PDX_CACHE_HOME"]
```

**Diagram sources**
- [app.py:1-27](file://engine/app.py#L1-L27)
- [paddle_engine.py:115-196](file://engine/paddle_engine.py#L115-L196)
- [Dockerfile.engine:39-50](file://Dockerfile.engine#L39-L50)

**Section sources**
- [app.py:1-27](file://engine/app.py#L1-L27)
- [paddle_engine.py:115-196](file://engine/paddle_engine.py#L115-L196)
- [Dockerfile.engine:1-64](file://Dockerfile.engine#L1-L64)

## Performance Considerations
- Prefer warm-up before peak traffic:
  - Use the preload endpoint to trigger model loading ahead of scanning.
- Keep concurrency conservative:
  - Default ENGINE_CONCURRENCY=1 avoids race conditions with Paddle sessions.
- Tune image dimensions:
  - Reduce ENGINE_MAX_DIMENSION if latency spikes under load.
- Enable MKLDNN selectively:
  - Only set ENGINE_MKLDNN=1 on environments where oneDNN is verified stable.
- Monitor health checks:
  - Allow sufficient start_period for session build in containerized deployments.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide

Common issues and resolutions:

- PaddleOCR not installed or import fails:
  - Symptom: EngineError mentioning import failure.
  - Action: Install dependencies from engine requirements and ensure paddleocr is available in the runtime environment.

- Model initialization failure:
  - Symptom: EngineError during PaddleOCR(...).
  - Action: Verify ENGINE_DET_MODEL and ENGINE_REC_MODEL exist and match the installed PaddleOCR/PaddleX versions. Check ENGINE_DEVICE matches your hardware.

- Inference failure:
  - Symptom: EngineError during predict().
  - Action: Inspect image preprocessing and ENGINE_MAX_DIMENSION. Ensure input images are valid arrays.

- Contract mismatch (missing rec_texts):
  - Symptom: EngineContractError indicating unexpected result shape.
  - Action: Update the adapter for the current PaddleOCR version or pin to a compatible release.

- First-run download slow or failing:
  - Symptom: Slow start or network timeout.
  - Action: Bake models into the image using the Dockerfile.engine warm step, or ensure internet access and correct PADDLE_PDX_CACHE_HOME permissions.

- MKLDNN instability:
  - Symptom: Crashes or executor errors when MKLDNN is enabled.
  - Action: Disable ENGINE_MKLDNN unless oneDNN is verified healthy on your build.

- Health check timeouts:
  - Symptom: Container reports unhealthy during startup.
  - Action: Increase start_period to accommodate session build time.

Version compatibility and model downloading:
- The project targets PaddleOCR 3.x with PP-OCRv5 mobile detection and recognition models.
- Weights are downloaded to ~/.paddlex by default; in containers, PADDLE_PDX_CACHE_HOME points to /home/engine/.paddlex.
- For offline deployments, bake the warmed cache into the image at build time.

**Section sources**
- [paddle_engine.py:33-49](file://engine/paddle_engine.py#L33-L49)
- [paddle_engine.py:150-184](file://engine/paddle_engine.py#L150-L184)
- [paddle_engine.py:200-222](file://engine/paddle_engine.py#L200-L222)
- [Dockerfile.engine:7-15](file://Dockerfile.engine#L7-L15)
- [Dockerfile.engine:39-50](file://Dockerfile.engine#L39-L50)
- [README.md:80-82](file://README.md#L80-L82)
- [README.md:131-137](file://README.md#L131-L137)

## Conclusion
The PaddleOCR integration layer provides a robust, lazy-loaded interface to PP-OCRv5 with strong error handling, clear configuration boundaries, and orientation-aware recognition. By controlling device selection, model variants, concurrency, and MKLDNN usage, operators can tune performance for CPU-only deployments while maintaining predictable behavior across environments. The Engine protocol enables testing and future extensibility without changing the surrounding pipeline.