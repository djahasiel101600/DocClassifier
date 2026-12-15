# PaddleOCR Engine Integration

<cite>
**Referenced Files in This Document**
- [paddle_engine.py](file://engine/paddle_engine.py)
- [preprocess.py](file://engine/preprocess.py)
- [pipeline.py](file://engine/pipeline.py)
- [api.py](file://engine/api.py)
- [schema.py](file://engine/schema.py)
- [lineset.py](file://engine/lineset.py)
- [extract.py](file://engine/extract.py)
- [requirements.txt](file://engine/requirements.txt)
- [Dockerfile.engine](file://Dockerfile.engine)
- [README.md](file://README.md)
- [test_pipeline.py](file://engine/tests/test_pipeline.py)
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
This document explains the PaddleOCR engine integration used by the DocClassifier extraction pipeline. It covers the Engine protocol abstraction, the real PaddleEngine implementation with PP-OCRv5 models, and the FakeEngine used for testing without OCR dependencies. It also documents model loading, image preprocessing, text recognition with bounding boxes, performance optimization, configuration options, device selection (CPU/GPU), memory management, and troubleshooting common OCR errors. Examples show how to initialize the engine, read images, and handle engine errors. The engine info structure includes name, version, models list, device type, and timing metrics.

## Project Structure
The OCR engine is implemented as a small FastAPI service under engine/. The key files are:
- paddle_engine.py: Engine protocol, PaddleEngine, FakeEngine, EngineInfo, and result-shape helpers
- preprocess.py: Image decoding, orientation handling, resizing, and contrast normalization
- pipeline.py: Orchestration from bytes to validated response, including engine selection and result building
- api.py: HTTP endpoints for health, warmup, process, train, and lexicon
- schema.py: Pydantic models for the API response contract
- lineset.py: Geometry-preserving container for recognized text lines
- extract.py: Deterministic field extraction rules using geometry and lexicon
- requirements.txt: Dependencies including PaddlePaddle and PaddleOCR
- Dockerfile.engine: Container build that pre-warms models and exposes port 8100
- README.md: Configuration variables and usage notes
- test_pipeline.py: Behavioral tests using FakeEngine and LineSet

```mermaid
graph TB
Client["Client / Scanner"] --> API["FastAPI Router<br/>/health, /warmup, /process"]
API --> Pipeline["Pipeline Orchestrator<br/>process_image()"]
Pipeline --> Preprocess["Image Preprocessing<br/>preprocess()"]
Pipeline --> EngineSel["Engine Selection<br/>get_engine()"]
EngineSel --> Paddle["PaddleEngine<br/>PP-OCRv5"]
EngineSel --> Fake["FakeEngine<br/>Test Double"]
Paddle --> Lineset["LineSet<br/>geometry + scores"]
Fake --> Lineset
Lineset --> Extract["Field Extraction<br/>read_fields()"]
Extract --> Schema["Pydantic Validation<br/>DocumentResult"]
Schema --> Response["HTTP Response"]
```

**Diagram sources**
- [api.py:28-90](file://engine/api.py#L28-L90)
- [pipeline.py:30-85](file://engine/pipeline.py#L30-L85)
- [preprocess.py:35-60](file://engine/preprocess.py#L35-L60)
- [paddle_engine.py:115-234](file://engine/paddle_engine.py#L115-L234)
- [lineset.py:59-179](file://engine/lineset.py#L59-L179)
- [extract.py:141-163](file://engine/extract.py#L141-L163)
- [schema.py:40-72](file://engine/schema.py#L40-L72)

**Section sources**
- [api.py:1-126](file://engine/api.py#L1-L126)
- [pipeline.py:1-164](file://engine/pipeline.py#L1-L164)
- [paddle_engine.py:1-292](file://engine/paddle_engine.py#L1-L292)
- [preprocess.py:1-61](file://engine/preprocess.py#L1-L61)
- [lineset.py:1-200](file://engine/lineset.py#L1-L200)
- [extract.py:1-449](file://engine/extract.py#L1-L449)
- [schema.py:1-72](file://engine/schema.py#L1-L72)
- [requirements.txt:1-29](file://engine/requirements.txt#L1-L29)
- [Dockerfile.engine:33-63](file://Dockerfile.engine#L33-L63)
- [README.md:209-230](file://README.md#L209-L230)
- [test_pipeline.py:1-349](file://engine/tests/test_pipeline.py#L1-L349)

## Core Components
- Engine protocol: Defines warm(), read(image) -> LineSet, and info property.
- PaddleEngine: Lazy-loading PP-OCRv5 reader with document and textline orientation, configurable device and models, MKLDNN toggle, and robust result parsing.
- FakeEngine: Deterministic stand-in returning rows with boxes for tests and ENGINE_FAKE mode.
- EngineInfo: Immutable metadata about the engine instance (name, version, models, device).
- preprocess(): Decodes, orients, resizes, and normalizes images into BGR uint8 arrays for PaddleOCR.
- pipeline.process_image(): Orchestrates preprocessing, engine read, classification, extraction, assessment, and validation.
- schema.DocumentResult and EngineModel: Strict response contracts including engine info and line payloads.
- lineset.LineSet: Geometry-aware container with spaced/squashed views, mean score, low share, blank detection, and row grouping.

Key responsibilities:
- PaddleEngine handles model loading, inference, and mapping PaddleOCR results to LineSet rows with bounding boxes and page rotation.
- preprocess ensures EXIF orientation is honored and input size is bounded for memory control.
- pipeline ties everything together and returns a validated DocumentResult with engine metrics.

**Section sources**
- [paddle_engine.py:28-234](file://engine/paddle_engine.py#L28-L234)
- [preprocess.py:22-60](file://engine/preprocess.py#L22-L60)
- [pipeline.py:30-85](file://engine/pipeline.py#L30-L85)
- [schema.py:14-72](file://engine/schema.py#L14-L72)
- [lineset.py:31-179](file://engine/lineset.py#L31-L179)

## Architecture Overview
The system follows a strict pipeline: preprocess -> engine read -> classify -> extract -> assess -> validate. Each step has one job; failures are real (engine load or decode), not retried. A blank cover yields low confidence rather than an error.

```mermaid
sequenceDiagram
participant Client as "Client"
participant API as "FastAPI Router"
participant Pipe as "Pipeline"
participant Prep as "Preprocess"
participant Eng as "Engine (Paddle/Fake)"
participant LS as "LineSet"
participant Ext as "Extract"
participant Sch as "Schema"
Client->>API : POST /process (image)
API->>Pipe : process_image(bytes)
Pipe->>Prep : preprocess(bytes)
Prep-->>Pipe : BGR uint8 array
Pipe->>Eng : read(array)
Eng-->>Pipe : LineSet(rows, width, height, rotation)
Pipe->>Ext : read_fields(lineset, docType)
Ext-->>Pipe : Extraction(fields, evidence)
Pipe->>Sch : validate(DocumentResult)
Sch-->>API : dict payload
API-->>Client : JSON response with engine metrics
```

**Diagram sources**
- [api.py:59-90](file://engine/api.py#L59-L90)
- [pipeline.py:62-85](file://engine/pipeline.py#L62-L85)
- [preprocess.py:35-60](file://engine/preprocess.py#L35-L60)
- [paddle_engine.py:200-234](file://engine/paddle_engine.py#L200-L234)
- [extract.py:141-163](file://engine/extract.py#L141-L163)
- [schema.py:40-72](file://engine/schema.py#L40-L72)

## Detailed Component Analysis

### Engine Protocol Abstraction
The Engine protocol defines the minimal interface required by the pipeline:
- warm(): Preload models if needed.
- read(image): Return a LineSet with text, scores, and boxes.
- info: Return EngineInfo describing the engine.

```mermaid
classDiagram
class Engine {
<<protocol>>
+warm() void
+read(image) LineSet
+info EngineInfo
}
class PaddleEngine {
-device string
-det_model string
-rec_model string
-use_doc_orientation bool
-use_textline_orientation bool
-mkldnn bool
-last_ms int
-_ocr Any
-_version string
+__init__(device, det_model, rec_model, use_doc_orientation, use_textline_orientation)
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
+name string
+version string
+models tuple
+device string
+as_dict() dict
}
Engine <|.. PaddleEngine : "implements"
Engine <|.. FakeEngine : "implements"
PaddleEngine --> EngineInfo : "returns"
FakeEngine --> EngineInfo : "returns"
```

**Diagram sources**
- [paddle_engine.py:51-112](file://engine/paddle_engine.py#L51-L112)
- [paddle_engine.py:115-234](file://engine/paddle_engine.py#L115-L234)

**Section sources**
- [paddle_engine.py:51-112](file://engine/paddle_engine.py#L51-L112)
- [paddle_engine.py:115-234](file://engine/paddle_engine.py#L115-L234)

### PaddleEngine Implementation with PP-OCRv5 Models
PaddleEngine provides lazy loading of PaddleOCR with PP-OCRv5 mobile detection and recognition models. It supports:
- Device selection via constructor parameter or ENGINE_DEVICE environment variable (default "cpu").
- Model names via constructor parameters or ENGINE_DET_MODEL / ENGINE_REC_MODEL environment variables (defaults to PP-OCRv5_mobile_det and PP-OCRv5_mobile_rec).
- Document and textline orientation classification enabled by default.
- MKLDNN toggle via ENGINE_MKLDNN (off by default due to known issues on some CPU builds; enable where oneDNN is healthy).
- Defensive parsing of PaddleOCR result shapes across 3.x releases, raising EngineContractError when keys change.

Model loading is deferred until first read() or warm(). The version is read from package metadata so /health can report installed PaddleOCR before any model load.

```mermaid
flowchart TD
Start(["PaddleEngine.read(image)"]) --> Load["_load() if not loaded"]
Load --> Import["import paddleocr"]
Import --> Init["Initialize PaddleOCR(det/rec models, device, orientation, mkldnn)"]
Init --> Predict["ocr.predict(input=image)"]
Predict --> Parse["_payload() and _first_sequence()"]
Parse --> Rows["Build rows(text, score, polygon)"]
Rows --> LineSet["LineSet.from_rows(width, height, page_rotation)"]
LineSet --> End(["Return LineSet"])
Predict --> |Exception| Error["Raise EngineError"]
Init --> |Exception| Error
```

**Diagram sources**
- [paddle_engine.py:150-234](file://engine/paddle_engine.py#L150-L234)

**Section sources**
- [paddle_engine.py:115-234](file://engine/paddle_engine.py#L115-L234)

### FakeEngine for Testing Without OCR Dependencies
FakeEngine returns deterministic rows with boxes, enabling full pipeline testing without Paddle. It supports:
- Configurable rows via ENGINE_FAKE_ROWS pointing to a JSON file of entries with text, score, and box.
- Fallback to image dimensions when no explicit width/height is provided.
- Page rotation propagation to LineSet.

Usage:
- Set ENGINE_FAKE=1 to swap in FakeEngine globally.
- Provide ENGINE_FAKE_ROWS path to fixture data.

**Section sources**
- [paddle_engine.py:78-112](file://engine/paddle_engine.py#L78-L112)
- [pipeline.py:30-60](file://engine/pipeline.py#L30-L60)
- [test_pipeline.py:1-349](file://engine/tests/test_pipeline.py#L1-L349)

### Image Preprocessing for OCR
preprocess() performs:
- Decode via Pillow with EXIF orientation correction.
- Resize to max dimension (default 1600 px, minimum 640 px) controlled by ENGINE_MAX_DIMENSION.
- Autocontrast and slight contrast enhancement.
- Convert RGB to BGR uint8 array for PaddleOCR detectors.

Errors during decode raise ValueError("Unable to read the uploaded image.").

**Section sources**
- [preprocess.py:22-60](file://engine/preprocess.py#L22-L60)

### Text Recognition with Bounding Boxes
PaddleEngine.read() maps PaddleOCR results to LineSet rows:
- Extracts rec_texts, rec_scores, and polygons (rec_polys or dt_polys).
- Captures page rotation from doc_preprocessor_res/doc_preprocessor/preprocessor blocks.
- Builds rows as (text, score, polygon) tuples.
- LineSet.from_rows() groups boxes into visual rows and orders left-to-right within each row.

Bounding boxes are preserved through the pipeline and included in the response lines payload.

**Section sources**
- [paddle_engine.py:200-234](file://engine/paddle_engine.py#L200-L234)
- [lineset.py:132-179](file://engine/lineset.py#L132-L179)

### Performance Optimization
- Lazy model loading avoids paying for Paddle import and model materialization unless needed.
- Max dimension cap bounds detection memory; values below 1400 px silently reduce accuracy.
- MKLDNN toggle allows enabling oneDNN acceleration where supported.
- Process-wide engine caching via lru_cache(get_engine) ensures one Paddle session per process.
- Concurrency limited to 1 by default because Paddle sessions are not thread-safe; ENGINE_CONCURRENCY can widen up to 4.
- Dockerfile.engine pre-warms models at build time to avoid cold-start latency.

**Section sources**
- [paddle_engine.py:115-184](file://engine/paddle_engine.py#L115-L184)
- [pipeline.py:30-40](file://engine/pipeline.py#L30-L40)
- [README.md:209-230](file://README.md#L209-L230)
- [Dockerfile.engine:33-63](file://Dockerfile.engine#L33-L63)

### Configuration Options
Environment variables controlling OCR behavior:
- ENGINE_DEVICE: Device type ("cpu" or "gpu"), default "cpu".
- ENGINE_DET_MODEL: Detection model name, default "PP-OCRv5_mobile_det".
- ENGINE_REC_MODEL: Recognition model name, default "PP-OCRv5_mobile_rec".
- ENGINE_MAX_DIMENSION: Longest side passed to the reader, default 1600, minimum 640.
- ENGINE_MKLDNN: Enable oneDNN acceleration ("1", "true", "yes", "on"), default off.
- ENGINE_FAKE: Swap to FakeEngine ("1", "true", "yes", "on").
- ENGINE_FAKE_ROWS: Path to JSON fixture for FakeEngine rows.
- ENGINE_DATASET_DIR: Dataset directory for training/lexicon operations.
- ENGINE_URL, ENGINE_REQUEST_TIMEOUT_MS, ENGINE_CONCURRENCY: Frontend/server settings.

These are documented in README.md and consumed by paddle_engine.py, preprocess.py, and pipeline.py.

**Section sources**
- [paddle_engine.py:126-146](file://engine/paddle_engine.py#L126-L146)
- [preprocess.py:26-32](file://engine/preprocess.py#L26-L32)
- [pipeline.py:30-60](file://engine/pipeline.py#L30-L60)
- [README.md:209-230](file://README.md#L209-L230)

### Memory Management
- Max dimension cap prevents excessive memory use on large images.
- Lazy loading defers heavy imports and model loads until necessary.
- Process-wide single engine instance avoids multiple model copies.
- Docker build caches models in image layers to avoid runtime downloads.

**Section sources**
- [preprocess.py:22-32](file://engine/preprocess.py#L22-L32)
- [paddle_engine.py:115-184](file://engine/paddle_engine.py#L115-L184)
- [Dockerfile.engine:33-63](file://Dockerfile.engine#L33-L63)

### Engine Info Structure
EngineInfo fields:
- name: Engine identifier ("paddleocr" or "fake").
- version: Installed PaddleOCR version string.
- models: Tuple of detection and recognition model names.
- device: Device type string.
- as_dict(): Converts to dict for API responses.

In the response, EngineModel extends this with ms (timing), pageRotation, width, and height.

**Section sources**
- [paddle_engine.py:51-64](file://engine/paddle_engine.py#L51-L64)
- [schema.py:24-38](file://engine/schema.py#L24-L38)
- [pipeline.py:130-139](file://engine/pipeline.py#L130-L139)

### Examples

#### Initialize the Engine
- Real engine: Construct PaddleEngine with device, det_model, rec_model, and orientation flags.
- Fake engine: Set ENGINE_FAKE=1 and optionally ENGINE_FAKE_ROWS to point to fixture JSON.

**Section sources**
- [paddle_engine.py:126-146](file://engine/paddle_engine.py#L126-L146)
- [pipeline.py:30-60](file://engine/pipeline.py#L30-L60)

#### Read Images
- Call process_image(image_bytes) from pipeline.py.
- Under the hood: preprocess -> engine.read -> LineSet -> extract -> validate.

**Section sources**
- [pipeline.py:62-85](file://engine/pipeline.py#L62-L85)
- [preprocess.py:35-60](file://engine/preprocess.py#L35-L60)
- [paddle_engine.py:200-234](file://engine/paddle_engine.py#L200-L234)

#### Handle Engine Errors
- EngineError raised on import failure or initialization/inference failure; mapped to HTTP 503 by api.py.
- ValueError raised on decode failure; mapped to HTTP 422.

**Section sources**
- [paddle_engine.py:33-48](file://engine/paddle_engine.py#L33-L48)
- [paddle_engine.py:150-184](file://engine/paddle_engine.py#L150-L184)
- [api.py:85-90](file://engine/api.py#L85-L90)

## Dependency Analysis
External dependencies:
- PaddlePaddle >=3.3,<4 and PaddleOCR >=3.3,<3.4 for OCR inference.
- FastAPI, uvicorn, python-multipart for HTTP server.
- Pydantic for response validation.
- Pillow and numpy for image handling.
- scikit-learn for optional classifier.

```mermaid
graph TB
Req["requirements.txt"] --> Paddle["paddlepaddle>=3.3,<4"]
Req --> OCR["paddleocr>=3.3,<3.4"]
Req --> FastAPI["fastapi>=0.115,<1"]
Req --> Uvicorn["uvicorn[standard]>=0.30,<1"]
Req --> Multipart["python-multipart>=0.0.9"]
Req --> Pydantic["pydantic>=2,<3"]
Req --> Pillow["pillow>=10"]
Req --> Numpy["numpy>=2"]
Req --> Sklearn["scikit-learn>=1.5,<2"]
```

**Diagram sources**
- [requirements.txt:1-29](file://engine/requirements.txt#L1-L29)

**Section sources**
- [requirements.txt:1-29](file://engine/requirements.txt#L1-L29)

## Performance Considerations
- Use ENGINE_MAX_DIMENSION to balance accuracy and memory; 1600 px is evaluated ceiling.
- Enable ENGINE_MKLDNN=1 only where oneDNN is healthy (Linux image noted in code comments).
- Keep ENGINE_CONCURRENCY=1 unless explicitly widened; Paddle sessions are not thread-safe.
- Warm models via /warmup to avoid first-call penalty.
- Prefer CPU build for compatibility; GPU support depends on PaddlePaddle installation and hardware.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- PaddleOCR not installed or failed to import: Ensure paddlepaddle and paddleocr are installed per requirements.txt. The engine raises EngineError with details.
- PaddleOCR could not initialise: Check device, model names, and MKLDNN setting. Verify models exist or are downloadable.
- Result shape mismatch: EngineContractError indicates PaddleOCR version changed keys; update adapter paths in paddle_engine.py.
- Blank or faded cover: Not an error; returns low confidence with review reasons.
- Large images causing memory pressure: Reduce ENGINE_MAX_DIMENSION.
- Slow cold start: Use /warmup or pre-warm in Dockerfile.engine.

**Section sources**
- [paddle_engine.py:33-48](file://engine/paddle_engine.py#L33-L48)
- [paddle_engine.py:150-184](file://engine/paddle_engine.py#L150-L184)
- [paddle_engine.py:248-269](file://engine/paddle_engine.py#L248-L269)
- [api.py:85-90](file://engine/api.py#L85-L90)

## Conclusion
The PaddleOCR engine integration provides a robust, configurable OCR layer with clear abstractions, defensive parsing, and strong testing support via FakeEngine. The pipeline enforces a strict flow from image bytes to validated responses, preserving geometry for downstream rule-based extraction. Configuration controls device, models, preprocessing, and performance toggles. With proper setup and troubleshooting, the engine delivers accurate field extraction for scanned covers while maintaining predictable behavior and measurable performance.

[No sources needed since this section summarizes without analyzing specific files]

## Appendices

### API Endpoints Summary
- GET /health: Returns status, service, version, engine info, maxDimension, datasetPath, modelsPath.
- POST /warmup: Loads models once; returns loaded flag, ms, and engine info.
- POST /process: Accepts image upload and optional schemas_json; returns DocumentResult with engine metrics.
- POST /train: Refits optional classifier on corpus plus corrections.
- POST /lexicon: Rebuilds lexicon from dataset.

**Section sources**
- [api.py:28-126](file://engine/api.py#L28-L126)

### Test Coverage Highlights
- Behavioral tests exercise extraction rules, confidence assessment, response contract, and edge cases like fused day ranges and missing titles.
- Tests run against LineSet and FakeEngine, ensuring no Paddle dependency in CI.

**Section sources**
- [test_pipeline.py:1-349](file://engine/tests/test_pipeline.py#L1-L349)