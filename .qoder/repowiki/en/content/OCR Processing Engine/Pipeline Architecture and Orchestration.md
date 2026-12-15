# Pipeline Architecture and Orchestration

<cite>
**Referenced Files in This Document**
- [pipeline.py](file://engine/pipeline.py)
- [preprocess.py](file://engine/preprocess.py)
- [classify.py](file://engine/classify.py)
- [extract.py](file://engine/extract.py)
- [confidence.py](file://engine/confidence.py)
- [paddle_engine.py](file://engine/paddle_engine.py)
- [lineset.py](file://engine/lineset.py)
- [normalize.py](file://engine/normalize.py)
- [schema.py](file://engine/schema.py)
- [api.py](file://engine/api.py)
- [app.py](file://engine/app.py)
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
This document explains the OCR pipeline architecture that turns an uploaded cover image into a validated, review-ready extraction result. The pipeline is intentionally linear and deterministic: preprocessing, engine read, classification, field extraction, confidence assessment, and schema validation run once in a fixed order. Each stage has one responsibility, there is no second inference pass, and there is no retry mechanism for remote models. Failures are treated as real system failures, while low-confidence results are surfaced with explicit reasons so a human can review them.

The design separates concerns cleanly:
- Preprocessing normalizes images for the OCR engine.
- The engine adapter reads text lines with geometry and per-line confidence.
- Classification identifies the document type using rules, optional custom keywords, and an optional trained classifier.
- Extraction pulls structured fields from recognized text using label adjacency and re-spacing.
- Confidence assessment converts evidence into a capped overall rating and per-field scores.
- Validation enforces the response contract before returning data to the HTTP layer.

## Project Structure
The OCR engine lives under `engine/`. The HTTP surface is implemented with FastAPI, and the process-wide engine singleton is created lazily through a cached function. Supporting modules provide normalization, geometry tracking, and schema validation.

```mermaid
graph TB
Client["Client"]
App["FastAPI app<br/>engine/app.py"]
Router["HTTP router<br/>engine/api.py"]
Pipeline["Pipeline orchestrator<br/>engine/pipeline.py"]
Preprocess["Preprocessor<br/>engine/preprocess.py"]
Engine["Engine adapter<br/>engine/paddle_engine.py"]
Lineset["LineSet container<br/>engine/lineset.py"]
Classify["Classifier<br/>engine/classify.py"]
Extract["Field extractor<br/>engine/extract.py"]
Normalize["Normalization helpers<br/>engine/normalize.py"]
Assess["Confidence assessor<br/>engine/confidence.py"]
Schema["Response schema<br/>engine/schema.py"]
Client --> App
App --> Router
Router --> Pipeline
Pipeline --> Preprocess
Pipeline --> Engine
Engine --> Lineset
Pipeline --> Classify
Pipeline --> Extract
Extract --> Normalize
Pipeline --> Assess
Pipeline --> Schema
```

**Diagram sources**
- [app.py:1-27](file://engine/app.py#L1-L27)
- [api.py:1-126](file://engine/api.py#L1-L126)
- [pipeline.py:1-164](file://engine/pipeline.py#L1-L164)
- [preprocess.py:1-61](file://engine/preprocess.py#L1-L61)
- [paddle_engine.py:1-292](file://engine/paddle_engine.py#L1-L292)
- [lineset.py:1-200](file://engine/lineset.py#L1-L200)
- [classify.py:1-222](file://engine/classify.py#L1-L222)
- [extract.py:1-449](file://engine/extract.py#L1-L449)
- [normalize.py:1-163](file://engine/normalize.py#L1-L163)
- [confidence.py:1-164](file://engine/confidence.py#L1-L164)
- [schema.py:1-72](file://engine/schema.py#L1-L72)

**Section sources**
- [app.py:1-27](file://engine/app.py#L1-L27)
- [api.py:1-126](file://engine/api.py#L1-L126)
- [pipeline.py:1-164](file://engine/pipeline.py#L1-L164)

## Core Components
- **Process-wide engine singleton**: A cached function returns either a fake engine or a PaddleOCR engine. The fake mode is enabled by the `ENGINE_FAKE` environment variable and can be fed rows via `ENGINE_FAKE_ROWS`.
- **Fixed six-stage pipeline**: `preprocess -> engine read -> classify -> extract -> assess -> validate`. There is no second inference pass and no retry path for model calls.
- **Error handling strategy**: Real engine failures raise a specific error and become HTTP 503. Low-confidence results do not fail; they produce review reasons and capped confidence ratings.
- **Performance monitoring**: Timing metrics include total read time and per-read engine latency, reported in the response payload.

Key responsibilities:
- `preprocess`: Decode, orient, resize, and contrast-normalize images.
- `paddle_engine`: Lazy load PaddleOCR, adapt its output to `LineSet`, and expose engine info.
- `classify`: Determine document type using rules, custom keywords, and optional trained classifier.
- `extract`: Extract title, unit code, series code, date coverage, and volume info using label adjacency and re-spacing.
- `confidence`: Produce per-field scores and an overall rating capped at medium until calibrated.
- `schema`: Validate the final payload against a strict Pydantic model.

**Section sources**
- [pipeline.py:30-85](file://engine/pipeline.py#L30-L85)
- [preprocess.py:26-61](file://engine/preprocess.py#L26-L61)
- [paddle_engine.py:33-113](file://engine/paddle_engine.py#L33-L113)
- [classify.py:100-131](file://engine/classify.py#L100-L131)
- [extract.py:141-163](file://engine/extract.py#L141-L163)
- [confidence.py:38-104](file://engine/confidence.py#L38-L104)
- [schema.py:40-72](file://engine/schema.py#L40-L72)

## Architecture Overview
The HTTP endpoint receives an image, delegates to the pipeline, and returns a validated result. The pipeline performs exactly one pass through each stage.

```mermaid
sequenceDiagram
participant Client as "Client"
participant API as "FastAPI /process<br/>engine/api.py"
participant Pipeline as "process_image<br/>engine/pipeline.py"
participant Pre as "preprocess<br/>engine/preprocess.py"
participant Eng as "Engine.read<br/>engine/paddle_engine.py"
participant Class as "classify<br/>engine/classify.py"
participant Ext as "read_fields<br/>engine/extract.py"
participant Conf as "assess<br/>engine/confidence.py"
participant Val as "DocumentResult<br/>engine/schema.py"
Client->>API : POST /process (image + schemas)
API->>Pipeline : process_image(image_bytes, document_schemas)
Pipeline->>Pre : preprocess(image_bytes)
Pre-->>Pipeline : BGR uint8 array
Pipeline->>Eng : read(array)
Eng-->>Pipeline : LineSet
Pipeline->>Class : classify(lineset, document_schemas)
Class-->>Pipeline : Classification
Pipeline->>Ext : read_fields(lineset, document_type)
Ext-->>Pipeline : Extraction
Pipeline->>Conf : assess(extraction, lineset, document_type, line_ids)
Conf-->>Pipeline : Assessment
Pipeline->>Val : validate(payload)
Val-->>API : DocumentResult
API-->>Client : JSON response with fields, confidence, reasons, engine metrics
```

**Diagram sources**
- [api.py:59-90](file://engine/api.py#L59-L90)
- [pipeline.py:62-163](file://engine/pipeline.py#L62-L163)
- [preprocess.py:35-61](file://engine/preprocess.py#L35-L61)
- [paddle_engine.py:200-234](file://engine/paddle_engine.py#L200-L234)
- [classify.py:100-131](file://engine/classify.py#L100-L131)
- [extract.py:141-163](file://engine/extract.py#L141-L163)
- [confidence.py:38-104](file://engine/confidence.py#L38-L104)
- [schema.py:40-72](file://engine/schema.py#L40-L72)

## Detailed Component Analysis

### Fixed Six-Stage Pipeline
The pipeline enforces a single-pass, fixed-order flow. Each step has one job:
- Preprocess: decode, orient, resize, normalize.
- Engine read: obtain text lines with geometry and confidence.
- Classify: determine document type.
- Extract: pull structured fields.
- Assess: compute per-field scores and overall confidence.
- Validate: enforce the response contract.

There is no second inference pass and no retry mechanism. A failure must be a real failure, such as the engine failing to load or the image being unreadable. Blank or faded covers are low-confidence results requiring review, not errors.

```mermaid
flowchart TD
Start(["Start"]) --> Pre["Preprocess image bytes"]
Pre --> Read["Engine read -> LineSet"]
Read --> Classify["Classify document type"]
Classify --> Extract["Extract fields"]
Extract --> Assess["Assess confidence and reasons"]
Assess --> Validate["Validate against schema"]
Validate --> End(["Return DocumentResult"])
```

**Diagram sources**
- [pipeline.py:1-11](file://engine/pipeline.py#L1-L11)
- [pipeline.py:62-163](file://engine/pipeline.py#L62-L163)

**Section sources**
- [pipeline.py:1-11](file://engine/pipeline.py#L1-L11)
- [pipeline.py:62-163](file://engine/pipeline.py#L62-L163)

### Process-Wide Engine Singleton and Fake Swapping
A cached function provides a single engine instance per process. When `ENGINE_FAKE` is set to a truthy value, the pipeline uses a deterministic fake engine instead of PaddleOCR. The fake engine can be populated with rows via `ENGINE_FAKE_ROWS`, enabling full UI and HTTP testing without a GPU or Paddle installation.

```mermaid
classDiagram
class Engine {
+warm() void
+read(image) LineSet
+info EngineInfo
}
class PaddleEngine {
+device string
+det_model string
+rec_model string
+last_ms int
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
class EngineInfo {
+name string
+version string
+models tuple
+device string
}
Engine <|.. PaddleEngine
Engine <|.. FakeEngine
PaddleEngine --> EngineInfo : "returns"
FakeEngine --> EngineInfo : "returns"
```

**Diagram sources**
- [paddle_engine.py:51-113](file://engine/paddle_engine.py#L51-L113)
- [paddle_engine.py:115-196](file://engine/paddle_engine.py#L115-L196)

Environment variables:
- `ENGINE_FAKE`: Enables fake engine mode.
- `ENGINE_FAKE_ROWS`: Path to a JSON fixture file for fake rows.
- `ENGINE_DEVICE`, `ENGINE_DET_MODEL`, `ENGINE_REC_MODEL`, `ENGINE_MKLDNN`: Configure the real Paddle engine.

**Section sources**
- [pipeline.py:30-60](file://engine/pipeline.py#L30-L60)
- [paddle_engine.py:78-113](file://engine/paddle_engine.py#L78-L113)
- [paddle_engine.py:126-196](file://engine/paddle_engine.py#L126-L196)

### Error Handling Strategy
Real failures are distinguished from low-confidence results:
- Engine loading or inference failures raise a specific error and map to HTTP 503.
- Image decoding failures raise a validation error and map to HTTP 422.
- Low-confidence results produce review reasons and a capped confidence rating.

```mermaid
flowchart TD
Upload["Upload image"] --> ValidateInput{"Valid format and size?"}
ValidateInput --> |No| Err4xx["HTTP 4xx error"]
ValidateInput --> |Yes| LoadEngine["Load engine"]
LoadEngine --> EngineOK{"Engine loaded?"}
EngineOK --> |No| Err503["HTTP 503: EngineError"]
EngineOK --> |Yes| ReadImage["Read image"]
ReadImage --> ReadOK{"Read succeeded?"}
ReadOK --> |No| Err503
ReadOK --> |Yes| Classify["Classify"]
Classify --> Extract["Extract fields"]
Extract --> Assess["Assess confidence"]
Assess --> ValidateSchema{"Schema valid?"}
ValidateSchema --> |No| Err422["HTTP 422: ValueError"]
ValidateSchema --> |Yes| Return["Return DocumentResult"]
```

**Diagram sources**
- [api.py:59-90](file://engine/api.py#L59-L90)
- [pipeline.py:62-163](file://engine/pipeline.py#L62-L163)
- [paddle_engine.py:33-49](file://engine/paddle_engine.py#L33-L49)

**Section sources**
- [api.py:59-90](file://engine/api.py#L59-L90)
- [paddle_engine.py:33-49](file://engine/paddle_engine.py#L33-L49)
- [pipeline.py:62-163](file://engine/pipeline.py#L62-L163)

### Performance Monitoring and Timing Metrics
Timing metrics are captured around the engine read call and included in the response payload:
- Total elapsed milliseconds for the read operation.
- Per-read engine latency exposed via `last_ms` on the engine instance.
- Engine metadata including name, version, models, device, page rotation, width, and height.

These values help operators detect slow reads, model initialization issues, and device bottlenecks.

**Section sources**
- [pipeline.py:72-85](file://engine/pipeline.py#L72-L85)
- [pipeline.py:130-139](file://engine/pipeline.py#L130-L139)
- [paddle_engine.py:200-234](file://engine/paddle_engine.py#L200-L234)

### Debugging Techniques for Pipeline Failures
- Use `ENGINE_FAKE=1` and `ENGINE_FAKE_ROWS` to exercise the full HTTP and UI path without Paddle.
- Inspect `engine.ms`, `engine.pageRotation`, `engine.width`, and `engine.height` in the response payload.
- Review `reviewReasons` and `confidenceReason` to understand why a result was marked low or medium confidence.
- Check `fieldEvidence` to see which rule produced each field and which line IDs were used.
- Confirm `maxDimension()` via `/health` to ensure preprocessing limits match expectations.

**Section sources**
- [pipeline.py:30-60](file://engine/pipeline.py#L30-L60)
- [pipeline.py:115-163](file://engine/pipeline.py#L115-L163)
- [api.py:28-40](file://engine/api.py#L28-L40)

## Dependency Analysis
The pipeline depends on several modules with clear boundaries:
- `pipeline` orchestrates stages and owns the engine singleton.
- `preprocess` prepares images for the engine.
- `paddle_engine` adapts PaddleOCR output to `LineSet`.
- `classify` uses `normalize.squash` and optional model artifacts.
- `extract` uses `normalize.clean`, `load_lexicon`, `respace_value`, and `marker_present`.
- `confidence` consumes `Extraction` and `LineSet` signals.
- `schema` validates the final payload.

```mermaid
graph LR
Pipeline["engine/pipeline.py"] --> Preprocess["engine/preprocess.py"]
Pipeline --> Paddle["engine/paddle_engine.py"]
Pipeline --> Classify["engine/classify.py"]
Pipeline --> Extract["engine/extract.py"]
Pipeline --> Confidence["engine/confidence.py"]
Pipeline --> Schema["engine/schema.py"]
Classify --> Normalize["engine/normalize.py"]
Extract --> Normalize
Paddle --> Lineset["engine/lineset.py"]
```

**Diagram sources**
- [pipeline.py:21-27](file://engine/pipeline.py#L21-L27)
- [classify.py:27-28](file://engine/classify.py#L27-L28)
- [extract.py:23-30](file://engine/extract.py#L23-L30)
- [paddle_engine.py:23-23](file://engine/paddle_engine.py#L23-L23)

**Section sources**
- [pipeline.py:21-27](file://engine/pipeline.py#L21-L27)
- [classify.py:27-28](file://engine/classify.py#L27-L28)
- [extract.py:23-30](file://engine/extract.py#L23-L30)
- [paddle_engine.py:23-23](file://engine/paddle_engine.py#L23-L23)

## Performance Considerations
- Preprocessing caps the long side to a configurable maximum dimension to bound detection memory while preserving accuracy.
- PaddleOCR models are loaded lazily to avoid paying for model initialization on health-only requests.
- OneDNN can be enabled via `ENGINE_MKLDNN=1` where supported; it is off by default due to compatibility constraints.
- Timing metrics are recorded per read and included in the response for observability.
- The response payload includes engine metadata to aid capacity planning and troubleshooting.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- **503 Service Unavailable**: Indicates a real engine failure during import or initialization. Verify PaddleOCR installation, model paths, and device settings.
- **422 Validation Error**: Indicates invalid input or schema mismatch. Check upload format, size limits, and document schema payload.
- **Low Confidence Results**: Not failures. Review `reviewReasons`, `confidenceReason`, `fieldScores`, and `fieldEvidence` to identify uncertain spacing, missing required fields, heuristic rules, or incomplete stamp markers.
- **Blank Covers**: Treated as low confidence with a reason indicating no printed text was recognized. No retry is performed.

Operational checks:
- Call `/health` to confirm engine info, max dimension, dataset path, and models path.
- Call `/warmup` to pre-load models and capture warmup timing.
- Inspect response fields `engine.ms`, `engine.pageRotation`, `engine.width`, and `engine.height`.

**Section sources**
- [api.py:28-56](file://engine/api.py#L28-L56)
- [api.py:59-90](file://engine/api.py#L59-L90)
- [confidence.py:38-104](file://engine/confidence.py#L38-L104)
- [confidence.py:133-163](file://engine/confidence.py#L133-L163)

## Conclusion
The OCR pipeline is a deterministic, single-pass system with clearly separated responsibilities. It avoids speculative retries and second inference passes, treating real failures distinctly from low-confidence results that require human review. The process-wide engine singleton supports both production PaddleOCR and a fully controllable fake engine. Performance metrics and rich evidence fields make the pipeline observable and debuggable, while strict schema validation ensures a stable contract for downstream consumers.

[No sources needed since this section summarizes without analyzing specific files]