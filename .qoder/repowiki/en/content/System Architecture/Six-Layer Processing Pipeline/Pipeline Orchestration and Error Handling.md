# Pipeline Orchestration and Error Handling

<cite>
**Referenced Files in This Document**
- [pipeline.py](file://engine/pipeline.py)
- [schema.py](file://engine/schema.py)
- [api.py](file://engine/api.py)
- [app.py](file://engine/app.py)
- [classify.py](file://engine/classify.py)
- [extract.py](file://engine/extract.py)
- [confidence.py](file://engine/confidence.py)
- [paddle_engine.py](file://engine/paddle_engine.py)
- [preprocess.py](file://engine/preprocess.py)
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
This document explains the pipeline orchestration system that coordinates six processing layers for cover image extraction. The pipeline enforces a strict sequential execution model: preprocessing, OCR engine read, classification, field extraction, confidence assessment, and schema validation. It also documents error handling strategies, timeout considerations, performance monitoring hooks, custom stage integration points, debugging techniques, and how both real and fake engines are used. Finally, it covers the validation layer that guarantees output schema compliance and the `build_result` function that assembles the final API payload.

## Project Structure
The relevant engine code is organized into focused modules:
- HTTP surface and lifecycle: `engine/app.py`, `engine/api.py`
- Pipeline orchestration: `engine/pipeline.py`
- Processing stages: `engine/preprocess.py`, `engine/paddle_engine.py`, `engine/classify.py`, `engine/extract.py`, `engine/confidence.py`
- Output contract: `engine/schema.py`

```mermaid
graph TB
App["FastAPI app<br/>engine/app.py"] --> Router["HTTP router<br/>engine/api.py"]
Router --> Process["POST /process<br/>engine/api.py"]
Process --> Pipeline["process_image<br/>engine/pipeline.py"]
Pipeline --> Preprocess["preprocess<br/>engine/preprocess.py"]
Pipeline --> Engine["Engine.read<br/>engine/paddle_engine.py"]
Pipeline --> BuildResult["build_result<br/>engine/pipeline.py"]
BuildResult --> Classify["classify<br/>engine/classify.py"]
BuildResult --> Extract["read_fields<br/>engine/extract.py"]
BuildResult --> Assess["assess<br/>engine/confidence.py"]
BuildResult --> Validate["DocumentResult.validate<br/>engine/schema.py"]
```

**Diagram sources**
- [app.py:1-27](file://engine/app.py#L1-L27)
- [api.py:1-126](file://engine/api.py#L1-L126)
- [pipeline.py:1-164](file://engine/pipeline.py#L1-L164)
- [preprocess.py:1-61](file://engine/preprocess.py#L1-L61)
- [paddle_engine.py:1-292](file://engine/paddle_engine.py#L1-L292)
- [classify.py:1-222](file://engine/classify.py#L1-L222)
- [extract.py:1-449](file://engine/extract.py#L1-L449)
- [confidence.py:1-164](file://engine/confidence.py#L1-L164)
- [schema.py:1-72](file://engine/schema.py#L1-L72)

**Section sources**
- [app.py:1-27](file://engine/app.py#L1-L27)
- [api.py:1-126](file://engine/api.py#L1-L126)
- [pipeline.py:1-164](file://engine/pipeline.py#L1-L164)

## Core Components
- HTTP entrypoint and router:
  - FastAPI application setup and router inclusion.
  - Endpoints for health, warmup, process, train, and lexicon.
- Pipeline orchestrator:
  - Single-process engine selection (real or fake).
  - Strict sequential flow from preprocessing to result assembly.
- Stages:
  - Preprocessing: decode, orient, resize, normalize.
  - Engine read: PaddleOCR adapter with defensive shape handling; FakeEngine for tests and local runs.
  - Classification: deterministic rules plus optional trained classifier fallback.
  - Extraction: deterministic field rules with geometry-aware label adjacency and re-spacing.
  - Assessment: per-field confidence and review reasons.
  - Validation: Pydantic schema enforcement on the assembled payload.

Key responsibilities and contracts are defined in these files:
- HTTP surface and error mapping: [api.py](file://engine/api.py)
- Pipeline orchestration and result assembly: [pipeline.py](file://engine/pipeline.py)
- Output schema contract: [schema.py](file://engine/schema.py)
- Stage implementations: [preprocess.py](file://engine/preprocess.py), [paddle_engine.py](file://engine/paddle_engine.py), [classify.py](file://engine/classify.py), [extract.py](file://engine/extract.py), [confidence.py](file://engine/confidence.py)

**Section sources**
- [api.py:1-126](file://engine/api.py#L1-L126)
- [pipeline.py:1-164](file://engine/pipeline.py#L1-L164)
- [schema.py:1-72](file://engine/schema.py#L1-L72)
- [preprocess.py:1-61](file://engine/preprocess.py#L1-L61)
- [paddle_engine.py:1-292](file://engine/paddle_engine.py#L1-L292)
- [classify.py:1-222](file://engine/classify.py#L1-L222)
- [extract.py:1-449](file://engine/extract.py#L1-L449)
- [confidence.py:1-164](file://engine/confidence.py#L1-L164)

## Architecture Overview
The pipeline enforces a fixed order with no retries or second inference passes. Each stage has one job and passes its output to the next. Errors are explicit:
- Engine load/read failures map to 503.
- Image decoding/validation failures map to 422.
- Schema validation failures map to 422.

```mermaid
sequenceDiagram
participant Client as "Client"
participant FastAPI as "FastAPI<br/>engine/app.py"
participant Router as "Router<br/>engine/api.py"
participant Pipeline as "Pipeline<br/>engine/pipeline.py"
participant Pre as "Preprocess<br/>engine/preprocess.py"
participant Eng as "Engine<br/>engine/paddle_engine.py"
participant Cls as "Classify<br/>engine/classify.py"
participant Ext as "Extract<br/>engine/extract.py"
participant Conf as "Assess<br/>engine/confidence.py"
participant Schema as "Schema<br/>engine/schema.py"
Client->>FastAPI : POST /process
FastAPI->>Router : route request
Router->>Router : validate file, size, schemas
Router->>Pipeline : process_image(image_bytes, document_schemas)
Pipeline->>Pre : preprocess(image_bytes)
Pre-->>Pipeline : numpy array
Pipeline->>Eng : read(array)
Eng-->>Pipeline : LineSet
Pipeline->>Pipeline : build_result(LineSet, document_schemas, engine_info, engine_ms)
Pipeline->>Cls : classify(lineset, document_schemas)
Pipeline->>Ext : read_fields(lineset, document_type)
Pipeline->>Conf : assess(extraction, lineset, document_type, type_line_ids, from_model)
Pipeline->>Schema : DocumentResult.model_validate(payload)
Schema-->>Pipeline : validated dict
Pipeline-->>Router : payload
Router-->>Client : JSON response
```

**Diagram sources**
- [app.py:1-27](file://engine/app.py#L1-L27)
- [api.py:59-90](file://engine/api.py#L59-L90)
- [pipeline.py:62-163](file://engine/pipeline.py#L62-L163)
- [preprocess.py:35-61](file://engine/preprocess.py#L35-L61)
- [paddle_engine.py:200-234](file://engine/paddle_engine.py#L200-L234)
- [classify.py:100-131](file://engine/classify.py#L100-L131)
- [extract.py:141-163](file://engine/extract.py#L141-L163)
- [confidence.py:38-104](file://engine/confidence.py#L38-L104)
- [schema.py:40-72](file://engine/schema.py#L40-L72)

## Detailed Component Analysis

### Pipeline Orchestration and Sequential Execution
The orchestrator selects an engine once per process and executes the following sequence:
1. Preprocess image bytes into a normalized array.
2. Read text lines via the selected engine.
3. Assemble the result by classifying, extracting fields, assessing confidence, and validating the payload.

```mermaid
flowchart TD
Start(["process_image"]) --> Pre["preprocess(image_bytes)"]
Pre --> Read["engine.read(array)"]
Read --> Build["build_result(lineset, document_schemas, engine_info, engine_ms)"]
Build --> Classify["classify(lineset, document_schemas)"]
Classify --> Extract["read_fields(lineset, document_type)"]
Extract --> Assess["assess(extraction, lineset, document_type, type_line_ids, from_model)"]
Assess --> Validate["DocumentResult.model_validate(payload)"]
Validate --> End(["Return payload"])
```

**Diagram sources**
- [pipeline.py:62-163](file://engine/pipeline.py#L62-L163)

Key behaviors:
- Engine selection:
  - Real engine: `PaddleEngine`.
  - Fake engine: `FakeEngine` when `ENGINE_FAKE` is set.
- Timing:
  - Total read time measured around `engine.read`.
  - Per-engine timing stored on the engine instance and included in the payload.
- Error propagation:
  - `EngineError` raised by the engine bubbles up to the HTTP layer.
  - `ValueError` raised during schema validation maps to 422.

**Section sources**
- [pipeline.py:30-40](file://engine/pipeline.py#L30-L40)
- [pipeline.py:62-85](file://engine/pipeline.py#L62-L85)
- [pipeline.py:88-163](file://engine/pipeline.py#L88-L163)

### Stage Interfaces and Data Transformation
- Preprocessing:
  - Decodes images, applies EXIF orientation, resizes within a bounded dimension, normalizes contrast, and returns a BGR array for the detector.
- Engine interface:
  - Protocol defines `warm`, `read`, and `info`.
  - `PaddleEngine` implements lazy loading, defensive parsing of PaddleOCR results, and conversion to `LineSet`.
  - `FakeEngine` provides deterministic rows for testing and local runs.
- Classification:
  - Deterministic rules over spaced and squashed text views.
  - Optional linear classifier fallback gated by margin and decision score.
- Extraction:
  - Deterministic field rules using regex and geometry-based label adjacency.
  - Re-spacing through lexicon with uncertainty flags.
- Assessment:
  - Per-field scoring based on line scores, heuristic rule usage, and spacing certainty.
  - Overall confidence capped at medium until calibrated.
- Validation:
  - Pydantic model enforces exact output contract; extra fields are forbidden.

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
+as_dict() dict
}
class LineSet {
+lines list
+spaced string
+squashed string
+blank bool
+mean_score float
+to_dicts() list
+line(id) TextLine
+line_for_squash_index(index) TextLine
}
class TextLineModel {
+id int
+text string
+score float
+box list
+rotation float
}
class EngineModel {
+name string
+version string
+models list
+device string
+ms int
+pageRotation float
+width int
+height int
}
class DocumentResult {
+title string
+unitCode string
+seriesCode string
+dateCoverage string
+volumeInfo string
+suggestedCategoryPrefix string
+matchedCategoryId int
+rawCoverText string
+confidence string
+confidenceReason string
+documentType string
+typeConfidence float
+schemaVersion int
+metadata dict
+metadataSchema list
+reviewReasons list
+fieldEvidence dict
+fieldScores dict
+lines list
+engine EngineModel
}
Engine <|.. PaddleEngine : "implements"
Engine <|.. FakeEngine : "implements"
PaddleEngine --> LineSet : "produces"
FakeEngine --> LineSet : "produces"
DocumentResult --> EngineModel : "contains"
DocumentResult --> TextLineModel : "contains"
```

**Diagram sources**
- [paddle_engine.py:67-97](file://engine/paddle_engine.py#L67-L97)
- [paddle_engine.py:115-234](file://engine/paddle_engine.py#L115-L234)
- [schema.py:14-72](file://engine/schema.py#L14-L72)

**Section sources**
- [preprocess.py:35-61](file://engine/preprocess.py#L35-L61)
- [paddle_engine.py:67-97](file://engine/paddle_engine.py#L67-L97)
- [paddle_engine.py:115-234](file://engine/paddle_engine.py#L115-L234)
- [classify.py:100-131](file://engine/classify.py#L100-L131)
- [extract.py:141-163](file://engine/extract.py#L141-L163)
- [confidence.py:38-104](file://engine/confidence.py#L38-L104)
- [schema.py:14-72](file://engine/schema.py#L14-L72)

### Error Handling Strategies
- Engine errors:
  - `EngineError` raised during import, initialization, or inference propagates to the HTTP layer as 503.
  - Contract errors for unexpected PaddleOCR shapes raise `EngineContractError`, which inherits from `EngineError`.
- Input validation:
  - Empty or oversized uploads return 400/413.
  - Invalid schema payloads return 422.
- Schema validation:
  - `DocumentResult.model_validate` raises `ValidationError`; caught and converted to 422 with a descriptive message.
- Blank vs failure:
  - A blank or faded cover is not a failure; it yields low confidence with review reasons.

```mermaid
flowchart TD
Upload["Upload received"] --> SizeCheck{"Size valid?"}
SizeCheck --> |No| Err413["413 Too Large"]
SizeCheck --> |Yes| Decode["Decode image"]
Decode --> DecodeOK{"Decoded?"}
DecodeOK --> |No| Err422A["422 Bad Request"]
DecodeOK --> |Yes| EngineRead["Engine.read"]
EngineRead --> EngineOK{"Engine OK?"}
EngineOK --> |No| Err503["503 Service Unavailable"]
EngineOK --> |Yes| Build["build_result"]
Build --> ValidateOK{"Schema valid?"}
ValidateOK --> |No| Err422B["422 Validation Error"]
ValidateOK --> |Yes| Return["Return payload"]
```

**Diagram sources**
- [api.py:59-90](file://engine/api.py#L59-L90)
- [pipeline.py:88-163](file://engine/pipeline.py#L88-L163)
- [paddle_engine.py:33-48](file://engine/paddle_engine.py#L33-L48)
- [paddle_engine.py:150-184](file://engine/paddle_engine.py#L150-L184)
- [paddle_engine.py:200-234](file://engine/paddle_engine.py#L200-L234)

**Section sources**
- [api.py:59-90](file://engine/api.py#L59-L90)
- [pipeline.py:88-163](file://engine/pipeline.py#L88-L163)
- [paddle_engine.py:33-48](file://engine/paddle_engine.py#L33-L48)
- [paddle_engine.py:150-184](file://engine/paddle_engine.py#L150-L184)
- [paddle_engine.py:200-234](file://engine/paddle_engine.py#L200-L234)

### Timeout Management
- There is no explicit per-stage timeout in the pipeline.
- Latency is tracked:
  - Total read time around `engine.read`.
  - Per-engine latency stored on `PaddleEngine.last_ms`.
- Timeouts should be enforced at the HTTP server or client level rather than inside the pipeline.

[No sources needed since this section provides general guidance]

### Performance Monitoring
- Engine metrics:
  - `engine.ms` reflects the last read duration.
  - `engine.name`, `engine.version`, `engine.models`, `engine.device`, `engine.pageRotation`, `engine.width`, `engine.height` provide context.
- Health endpoint exposes:
  - Service version, engine info, max dimension, dataset path, models path.
- Warmup endpoint:
  - Loads models once to avoid first-request penalty.

**Section sources**
- [pipeline.py:72-85](file://engine/pipeline.py#L72-L85)
- [paddle_engine.py:186-196](file://engine/paddle_engine.py#L186-L196)
- [api.py:28-56](file://engine/api.py#L28-L56)

### Custom Stage Implementations
To add or replace a stage:
- Define a new function that accepts the expected input and returns the expected output.
- Integrate it into `build_result` or `process_image` while preserving the strict sequential order.
- Ensure any new computed values are added to `DocumentResult` before they reach the UI.

Example integration points:
- Insert a post-processing step after `assess` and before `model_validate`.
- Add a logging hook around `engine.read` to capture per-image metrics.

[No sources needed since this section provides general guidance]

### Pipeline Debugging Techniques
- Use `ENGINE_FAKE=1` to run without Paddle:
  - Provide `ENGINE_FAKE_ROWS` pointing to a JSON fixture.
- Inspect intermediate data:
  - `lineset.spaced`, `lineset.squashed`, `lineset.to_dicts()` reveal recognized text and boxes.
  - `classification.line_ids` show evidence lines for type classification.
  - `extraction.evidence` shows rule-to-line mappings.
  - `assessment.reasons` and `assessment.field_scores` explain confidence.
- Validate schema early:
  - Run `DocumentResult.model_validate` locally to catch missing or extra fields.

**Section sources**
- [pipeline.py:30-60](file://engine/pipeline.py#L30-L60)
- [pipeline.py:96-163](file://engine/pipeline.py#L96-L163)
- [schema.py:14-72](file://engine/schema.py#L14-L72)

### Integration with Real and Fake Engines
- Real engine:
  - `PaddleEngine` lazily loads PP-OCRv5 models and performs inference.
  - Defensive parsing handles multiple PaddleOCR result shapes.
- Fake engine:
  - `FakeEngine` returns deterministic rows for tests and local development.
  - Useful for exercising the full HTTP and UI path without Paddle installed.

**Section sources**
- [paddle_engine.py:67-97](file://engine/paddle_engine.py#L67-L97)
- [paddle_engine.py:115-234](file://engine/paddle_engine.py#L115-L234)
- [pipeline.py:30-60](file://engine/pipeline.py#L30-L60)

### Validation Layer and build_result
- Validation:
  - `DocumentResult` uses `extra="forbid"` to fail loudly on unknown fields.
  - Every new field must be declared here first.
- build_result:
  - Orchestrates classification, extraction, assessment, and payload assembly.
  - Includes metadata keys even if empty to preserve round-tripping.
  - Validates the payload against `DocumentResult` and updates with schema-specific fields when present.

**Section sources**
- [schema.py:1-72](file://engine/schema.py#L1-L72)
- [pipeline.py:88-163](file://engine/pipeline.py#L88-L163)

## Dependency Analysis
```mermaid
graph LR
App["engine/app.py"] --> Api["engine/api.py"]
Api --> Pipeline["engine/pipeline.py"]
Pipeline --> Preprocess["engine/preprocess.py"]
Pipeline --> Paddle["engine/paddle_engine.py"]
Pipeline --> Classify["engine/classify.py"]
Pipeline --> Extract["engine/extract.py"]
Pipeline --> Confidence["engine/confidence.py"]
Pipeline --> Schema["engine/schema.py"]
```

**Diagram sources**
- [app.py:1-27](file://engine/app.py#L1-L27)
- [api.py:1-126](file://engine/api.py#L1-L126)
- [pipeline.py:1-164](file://engine/pipeline.py#L1-L164)
- [preprocess.py:1-61](file://engine/preprocess.py#L1-L61)
- [paddle_engine.py:1-292](file://engine/paddle_engine.py#L1-L292)
- [classify.py:1-222](file://engine/classify.py#L1-L222)
- [extract.py:1-449](file://engine/extract.py#L1-L449)
- [confidence.py:1-164](file://engine/confidence.py#L1-L164)
- [schema.py:1-72](file://engine/schema.py#L1-L72)

**Section sources**
- [app.py:1-27](file://engine/app.py#L1-L27)
- [api.py:1-126](file://engine/api.py#L1-L126)
- [pipeline.py:1-164](file://engine/pipeline.py#L1-L164)

## Performance Considerations
- Preprocessing caps long side to bound detection memory; staying above evaluated thresholds preserves accuracy.
- Engine reads track latency; include `engine.ms` in responses for monitoring.
- Warmup endpoint preloads models to reduce first-request latency.
- Avoid adding retries or second inference passes; the pipeline is intentionally single-pass.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- 503 Service Unavailable:
  - Cause: PaddleOCR import or initialization failed, or inference raised an exception.
  - Action: Check environment variables (`ENGINE_DEVICE`, `ENGINE_DET_MODEL`, `ENGINE_REC_MODEL`, `ENGINE_MKLDNN`) and ensure PaddleOCR is installed.
- 422 Validation Error:
  - Cause: Extracted fields do not match `DocumentResult` schema.
  - Action: Verify all required fields are present and no extra fields are emitted.
- 413 Payload Too Large:
  - Cause: Image exceeds maximum upload size or schema payload too large.
  - Action: Reduce image size or schema complexity.
- Blank or faded covers:
  - Expected behavior: Low confidence with review reasons; not a failure.
  - Action: Review `confidenceReason` and `reviewReasons` in the response.

**Section sources**
- [api.py:59-90](file://engine/api.py#L59-L90)
- [pipeline.py:88-163](file://engine/pipeline.py#L88-L163)
- [paddle_engine.py:150-184](file://engine/paddle_engine.py#L150-L184)
- [paddle_engine.py:200-234](file://engine/paddle_engine.py#L200-L234)

## Conclusion
The pipeline enforces a strict, single-pass execution model across six well-defined stages. Errors are explicit and mapped to appropriate HTTP statuses, while performance metrics are captured and exposed. The validation layer ensures output schema compliance, and `build_result` assembles a comprehensive payload including evidence and engine context. Using the fake engine simplifies local development and testing, while the real engine integrates robustly with PP-OCRv5. For extensions, integrate new stages carefully to preserve the sequential contract and update the schema accordingly.