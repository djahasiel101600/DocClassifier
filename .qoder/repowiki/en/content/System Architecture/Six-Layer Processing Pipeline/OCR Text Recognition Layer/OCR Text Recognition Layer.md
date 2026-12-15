# OCR Text Recognition Layer

<cite>
**Referenced Files in This Document**
- [paddle_engine.py](file://engine/paddle_engine.py)
- [lineset.py](file://engine/lineset.py)
- [preprocess.py](file://engine/preprocess.py)
- [pipeline.py](file://engine/pipeline.py)
- [extract.py](file://engine/extract.py)
- [confidence.py](file://engine/confidence.py)
- [normalize.py](file://engine/normalize.py)
- [schema.py](file://engine/schema.py)
- [api.py](file://engine/api.py)
- [test_pipeline.py](file://engine/tests/test_pipeline.py)
- [README.md](file://README.md)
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
This document explains the OCR text recognition layer that converts preprocessed images into structured LineSet objects and then into field extractions with confidence and evidence. The layer integrates PaddleOCR for detection and recognition, preserves geometry (bounding boxes), maps image coordinates to logical line structures, and provides both a real engine and a deterministic fake engine for testing. It also covers error handling, output formats, performance tuning, and debugging techniques for accuracy issues.

## Project Structure
The OCR pipeline is organized into focused modules:
- Preprocessing normalizes images for PaddleOCR.
- The Paddle adapter calls PaddleOCR and produces rows of text, scores, and polygons.
- LineSet organizes lines into reading order, computes views, and aggregates signals.
- Extraction reads fields using regex and geometry-aware adjacency.
- Confidence assesses per-field and overall confidence.
- Normalization handles digit folding and re-spacing of de-spaced runs.
- Schema defines the response contract.
- API exposes endpoints including health, warmup, process, train, and lexicon.
- Tests validate behavior without requiring Paddle.

```mermaid
graph TB
A["Image bytes"] --> B["Preprocess<br/>decode, orient, resize, contrast"]
B --> C["PaddleEngine.read()<br/>PP-OCRv5 detect + recognize"]
C --> D["LineSet.from_rows()<br/>group by visual row, sort L→R"]
D --> E["Extract.read_fields()<br/>regex + label adjacency"]
E --> F["Confidence.assess()<br/>per-field + overall rating"]
F --> G["Schema.DocumentResult<br/>validated payload"]
H["FakeEngine"] -.-> C
I["API /process"] --> J["Pipeline.process_image()"]
J --> C
J --> E
J --> F
J --> G
```

**Diagram sources**
- [preprocess.py:35-60](file://engine/preprocess.py#L35-L60)
- [paddle_engine.py:115-234](file://engine/paddle_engine.py#L115-L234)
- [lineset.py:132-179](file://engine/lineset.py#L132-L179)
- [extract.py:141-163](file://engine/extract.py#L141-L163)
- [confidence.py:38-104](file://engine/confidence.py#L38-L104)
- [schema.py:40-72](file://engine/schema.py#L40-L72)
- [api.py:59-90](file://engine/api.py#L59-L90)
- [pipeline.py:62-85](file://engine/pipeline.py#L62-L85)

**Section sources**
- [README.md:15-43](file://README.md#L15-L43)
- [api.py:28-90](file://engine/api.py#L28-L90)
- [pipeline.py:1-164](file://engine/pipeline.py#L1-L164)

## Core Components
- PaddleEngine: Lazy loader for PaddleOCR, configuration via environment variables, robust result parsing, and conversion to LineSet.
- FakeEngine: Deterministic stand-in returning predefined rows; supports ENGINE_FAKE mode.
- LineSet: Geometry-preserving container with spaced/squashed views, reading-order grouping, bounding box normalization, and aggregate metrics.
- Extract: Field extraction rules leveraging squashed text and label adjacency.
- Confidence: Per-field scoring and overall assessment capped at medium until calibration.
- Normalize: Digit folding and lexicon-based re-spacing of de-spaced runs.
- Schema: Strict Pydantic models for the response contract.
- Pipeline: Orchestrates preprocess → read → classify → extract → assess → validate.

Key responsibilities:
- Convert raw image bytes to a LineSet with text, score, box, rotation.
- Map image-space boxes to logical line IDs used downstream.
- Provide confidence and review reasons for clerks.

**Section sources**
- [paddle_engine.py:28-234](file://engine/paddle_engine.py#L28-L234)
- [lineset.py:31-179](file://engine/lineset.py#L31-L179)
- [extract.py:141-163](file://engine/extract.py#L141-L163)
- [confidence.py:38-104](file://engine/confidence.py#L38-L104)
- [normalize.py:45-163](file://engine/normalize.py#L45-L163)
- [schema.py:14-72](file://engine/schema.py#L14-L72)
- [pipeline.py:62-164](file://engine/pipeline.py#L62-L164)

## Architecture Overview
The OCR layer follows a strict sequence:
1. Preprocess decodes EXIF orientation, resizes within a max dimension, and enhances contrast.
2. PaddleEngine lazily loads PaddleOCR and runs detection/recognition, extracting rec_texts, rec_scores, and polygons.
3. LineSet groups boxes into visual rows, sorts left-to-right, and builds spaced/squashed views plus aggregate metrics.
4. Extract uses squashed text and geometry-aware label adjacency to populate fields and record evidence.
5. Confidence evaluates per-field scores, heuristic rules, and spacing certainty, producing an overall rating capped at medium.
6. Pipeline validates the result against the schema and returns a payload including lines, engine info, and review reasons.

```mermaid
sequenceDiagram
participant Client as "Client"
participant API as "FastAPI /process"
participant Pipe as "Pipeline.process_image"
participant Prep as "Preprocess"
participant Eng as "PaddleEngine/FakeEngine"
participant LS as "LineSet"
participant Ext as "Extract.read_fields"
participant Conf as "Confidence.assess"
participant Sch as "Schema.validate"
Client->>API : POST /process (image, schemas_json)
API->>Pipe : process_image(image_bytes, schemas)
Pipe->>Prep : preprocess(image_bytes)
Prep-->>Pipe : BGR uint8 array
Pipe->>Eng : read(image_array)
Eng-->>Pipe : LineSet
Pipe->>Ext : read_fields(lineset, document_type)
Ext-->>Pipe : Extraction(fields, evidence, uncertain_spacing)
Pipe->>Conf : assess(extraction, lineset, ...)
Conf-->>Pipe : Assessment(confidence, reasons, field_scores)
Pipe->>Sch : model_validate(payload)
Sch-->>Pipe : DocumentResult
Pipe-->>API : dict payload
API-->>Client : JSON response
```

**Diagram sources**
- [api.py:59-90](file://engine/api.py#L59-L90)
- [pipeline.py:62-164](file://engine/pipeline.py#L62-L164)
- [preprocess.py:35-60](file://engine/preprocess.py#L35-L60)
- [paddle_engine.py:115-234](file://engine/paddle_engine.py#L115-L234)
- [lineset.py:132-179](file://engine/lineset.py#L132-L179)
- [extract.py:141-163](file://engine/extract.py#L141-L163)
- [confidence.py:38-104](file://engine/confidence.py#L38-L104)
- [schema.py:40-72](file://engine/schema.py#L40-L72)

## Detailed Component Analysis

### PaddleOCR Integration and Engine Contract
- PaddleEngine lazily imports PaddleOCR and constructs it with document/textline orientation enabled.
- Configuration via environment variables: device, detection model, recognition model, MKLDNN toggle.
- Result parsing is defensive: tries multiple shapes and keys, raising EngineContractError if the payload cannot be understood.
- Converts results to rows of (text, score, polygon), extracts page rotation from the preprocessor block, and builds a LineSet.

```mermaid
classDiagram
class Engine {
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
-_ocr Any
-_version string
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
Engine <|.. PaddleEngine
Engine <|.. FakeEngine
```

**Diagram sources**
- [paddle_engine.py:67-113](file://engine/paddle_engine.py#L67-L113)
- [paddle_engine.py:115-196](file://engine/paddle_engine.py#L115-L196)

**Section sources**
- [paddle_engine.py:28-234](file://engine/paddle_engine.py#L28-L234)

### Preprocessing and Image Normalization
- Decodes with Pillow, applies EXIF transpose, ensures RGB.
- Resizes to a maximum dimension (default 1600 px, minimum 640 px).
- Applies autocontrast and slight contrast enhancement.
- Returns a contiguous BGR uint8 array suitable for PaddleOCR detectors.

```mermaid
flowchart TD
Start(["Input bytes"]) --> Decode["Decode with Pillow<br/>EXIF transpose, RGB"]
Decode --> Resize{"max(size) > limit?"}
Resize --> |Yes| Thumbnail["thumbnail(limit, limit, LANCZOS)"]
Resize --> |No| Contrast["autocontrast(cutoff=1)"]
Thumbnail --> Contrast
Contrast --> Enhance["Contrast.enhance(1.15)"]
Enhance --> ToArray["np.asarray(uint8)"]
ToArray --> Swap["RGB -> BGR copy"]
Swap --> End(["BGR uint8 ndarray"])
```

**Diagram sources**
- [preprocess.py:35-60](file://engine/preprocess.py#L35-L60)

**Section sources**
- [preprocess.py:1-61](file://engine/preprocess.py#L1-L61)

### LineSet Data Structure and Coordinate Mapping
- TextLine holds id, text, score, box (x0,y0,x1,y1), and rotation.
- LineSet.from_rows accepts (text, score, polygon) tuples, cleans text, computes bounds from polygons or boxes, groups into visual rows using median height bucketing, sorts left-to-right, and assigns ids.
- Provides spaced view (newline-separated lines) and squashed view (A-Z0-9 uppercase only) with a map back to line ids.
- Aggregates mean_score, low_share, blank detection.
- to_dicts caps output to longest lines first, limited size, preserving page order.

```mermaid
flowchart TD
Rows["Rows: (text, score, polygon)"] --> Clean["Clean text, compute bounds"]
Clean --> Group["Group by visual row<br/>bucket = median_height * 0.5"]
Group --> Sort["Sort by row, then x"]
Sort --> Build["Build TextLine(id, text, score, box, rotation)"]
Build --> Views["spaced / squashed + squash_map"]
Views --> Metrics["mean_score / low_share / blank"]
Views --> Output["to_dicts(limit=80)"]
```

**Diagram sources**
- [lineset.py:31-179](file://engine/lineset.py#L31-L179)

**Section sources**
- [lineset.py:1-200](file://engine/lineset.py#L1-L200)

### Text Detection Algorithms and Coordinate Mapping
- PaddleEngine calls ocr.predict(input=image) and iterates over results.
- Payload extraction supports multiple shapes and keys: rec_texts, rec_scores, rec_polys/dt_polys, and doc orientation blocks.
- Page rotation is extracted from preprocessor blocks when present.
- Coordinates are normalized to axis-aligned boxes via _bounds, accepting either corner polygons or (x0,y0,x1,y1) tuples.
- LineSet.from_rows maps these boxes to logical line ids and reading order.

```mermaid
sequenceDiagram
participant PE as "PaddleEngine.read"
participant PO as "PaddleOCR.predict"
participant PL as "_payload/_first_sequence"
participant LS as "LineSet.from_rows"
PE->>PO : predict(image)
PO-->>PE : results
PE->>PL : parse rec_texts/rec_scores/rec_polys
PL-->>PE : texts, scores, polygons
PE->>LS : from_rows(rows, width, height, page_rotation)
LS-->>PE : LineSet(lines, width, height, page_rotation)
```

**Diagram sources**
- [paddle_engine.py:200-234](file://engine/paddle_engine.py#L200-L234)
- [paddle_engine.py:240-291](file://engine/paddle_engine.py#L240-L291)
- [lineset.py:132-179](file://engine/lineset.py#L132-L179)

**Section sources**
- [paddle_engine.py:200-291](file://engine/paddle_engine.py#L200-L291)
- [lineset.py:132-200](file://engine/lineset.py#L132-L200)

### Field Extraction and Evidence
- Extract.read_fields folds digits, loads lexicon, and runs rules for date, series, unit, title, volume info.
- Uses squashed text for matching and label_adjacent_value for geometry-aware values after labels.
- Records evidence mapping fields to line ids and rule names.
- Marks uncertain_spacing when re-spacing could not fully segment a value.

```mermaid
flowchart TD
Input["LineSet.spaced"] --> Fold["fold_digits(text)"]
Fold --> Rules["Regex rules for date/series/unit/title/volume"]
Rules --> Adjacency["label_adjacent_value(lineset, needle)"]
Adjacency --> Evidence["record(field, rule, line_ids)"]
Rules --> Uncertain["uncertain_spacing set on failed respace"]
Evidence --> Output["Extraction(fields, evidence, uncertain_spacing)"]
```

**Diagram sources**
- [extract.py:141-163](file://engine/extract.py#L141-L163)
- [extract.py:405-449](file://engine/extract.py#L405-L449)

**Section sources**
- [extract.py:1-449](file://engine/extract.py#L1-L449)

### Confidence Assessment
- assess checks blank cover, unknown type, required fields, stamp completeness, spacing uncertainty, and per-field worst line score.
- Heuristic rules lower confidence; uncertain spacing lowers confidence.
- Overall confidence is capped at medium until blind-set calibration exists.
- facts_from generates clerk-readable explanations.

```mermaid
flowchart TD
Start(["Assessment input"]) --> Blank{"lineset.blank?"}
Blank --> |Yes| LowBlank["confidence=low, reasons=[blank_cover]"]
Blank --> |No| Type{"document_type == UNKNOWN?"}
Type --> |Yes| AddUnknown["reasons += unknown_type"]
Type --> |No| Required["Check required fields"]
Required --> Stamps["_stamp_reasons(volume_info)"]
Stamps --> Spacing["spacing_uncertain flags"]
Spacing --> Scores["Per-field worst line score + heuristic flag"]
Scores --> Cap["Cap overall at medium"]
Cap --> Facts["facts_from(...)"]
```

**Diagram sources**
- [confidence.py:38-104](file://engine/confidence.py#L38-L104)
- [confidence.py:133-163](file://engine/confidence.py#L133-L163)

**Section sources**
- [confidence.py:1-164](file://engine/confidence.py#L1-L164)

### Normalization: Digit Folding and Re-spacing
- fold_digits repairs zeros read as O inside digit contexts.
- squash removes non-alphanumeric characters and uppercases for rule matching.
- respace_token segments de-spaced capital runs using a lexicon with dynamic programming; returns certain only if all pieces are known words and more than one piece.
- respace_value processes every alpha run in a value, preserving separators like hyphens.

```mermaid
flowchart TD
Token["De-spaced token"] --> Segment["_segment(token, words)"]
Segment --> Found{"All pieces known?"}
Found --> |Yes| Join["Join with spaces"]
Found --> |No| Keep["Return original, certain=False"]
Join --> Certain["certain=True if >1 piece"]
Keep --> Certain
```

**Diagram sources**
- [normalize.py:45-163](file://engine/normalize.py#L45-L163)

**Section sources**
- [normalize.py:1-163](file://engine/normalize.py#L1-L163)

### Response Schema and Output Formats
- TextLineModel includes id, text, score, box, rotation.
- EngineModel includes name, version, models, device, ms, pageRotation, width, height.
- DocumentResult includes filing fields, routing/presentation fields, classification, metadata, review reasons, field evidence, field scores, lines, and engine info.
- build_result populates payload, validates with Pydantic, and augments with schema version/metadata when matched.

```mermaid
erDiagram
TEXT_LINE_MODEL {
int id
string text
float score
list<int> box
float rotation
}
ENGINE_MODEL {
string name
string version
list<string> models
string device
int ms
float pageRotation
int width
int height
}
DOCUMENT_RESULT {
string title
string unitCode
string seriesCode
string dateCoverage
string volumeInfo
string suggestedCategoryPrefix
int matchedCategoryId
string rawCoverText
string confidence
string confidenceReason
string documentType
float typeConfidence
int schemaVersion
dict metadata
list<dict> metadataSchema
list<string> reviewReasons
dict fieldEvidence
dict fieldScores
list<TextLineModel> lines
EngineModel engine
}
DOCUMENT_RESULT ||--o{ TEXT_LINE_MODEL : "lines"
DOCUMENT_RESULT ||--|| ENGINE_MODEL : "engine"
```

**Diagram sources**
- [schema.py:14-72](file://engine/schema.py#L14-L72)
- [pipeline.py:88-164](file://engine/pipeline.py#L88-L164)

**Section sources**
- [schema.py:1-72](file://engine/schema.py#L1-L72)
- [pipeline.py:88-164](file://engine/pipeline.py#L88-L164)

### Real vs Fake Engines
- get_engine selects FakeEngine when ENGINE_FAKE is set, otherwise PaddleEngine.
- FakeEngine returns deterministic rows constructed from a fixture file or defaults, enabling full UI and API testing without Paddle.
- Tests assert behavior across extraction, confidence, and response contract using FakeEngine.

```mermaid
flowchart TD
Env{"ENGINE_FAKE set?"} --> |Yes| Fake["FakeEngine(rows=fixture)"]
Env --> |No| Real["PaddleEngine()"]
Fake --> Read["read(image) -> LineSet"]
Real --> Read
```

**Diagram sources**
- [pipeline.py:30-60](file://engine/pipeline.py#L30-L60)
- [paddle_engine.py:78-113](file://engine/paddle_engine.py#L78-L113)

**Section sources**
- [pipeline.py:30-60](file://engine/pipeline.py#L30-L60)
- [paddle_engine.py:78-113](file://engine/paddle_engine.py#L78-L113)
- [test_pipeline.py:1-349](file://engine/tests/test_pipeline.py#L1-L349)

## Dependency Analysis
- preprocess depends on Pillow and numpy; outputs BGR uint8 array.
- paddle_engine depends on lineset and optionally paddleocr; raises EngineError/EngineContractError on failures.
- pipeline orchestrates preprocess, engine read, classify, extract, assess, and schema validation.
- extract depends on normalize and lineset; records evidence mapping fields to line ids.
- confidence depends on extract and lineset; computes per-field and overall ratings.
- schema defines strict contracts for response payloads.
- api wires HTTP endpoints to pipeline functions and maps exceptions to HTTP status codes.

```mermaid
graph LR
Pre["preprocess.py"] --> Eng["paddle_engine.py"]
Eng --> LS["lineset.py"]
LS --> Ext["extract.py"]
Ext --> Norm["normalize.py"]
Ext --> Conf["confidence.py"]
LS --> Conf
Pipe["pipeline.py"] --> Pre
Pipe --> Eng
Pipe --> Ext
Pipe --> Conf
Pipe --> Sch["schema.py"]
Api["api.py"] --> Pipe
```

**Diagram sources**
- [preprocess.py:1-61](file://engine/preprocess.py#L1-L61)
- [paddle_engine.py:1-292](file://engine/paddle_engine.py#L1-L292)
- [lineset.py:1-200](file://engine/lineset.py#L1-L200)
- [extract.py:1-449](file://engine/extract.py#L1-L449)
- [confidence.py:1-164](file://engine/confidence.py#L1-L164)
- [pipeline.py:1-164](file://engine/pipeline.py#L1-L164)
- [schema.py:1-72](file://engine/schema.py#L1-L72)
- [api.py:1-126](file://engine/api.py#L1-L126)

**Section sources**
- [pipeline.py:1-164](file://engine/pipeline.py#L1-L164)
- [api.py:1-126](file://engine/api.py#L1-L126)

## Performance Considerations
- Max dimension cap prevents excessive memory usage during detection; default 1600 px, minimum 640 px.
- PaddleEngine lazy loading defers model load until first use; warm endpoint preloads models to avoid first-request penalty.
- MKLDNN can be enabled via ENGINE_MKLDNN where supported; disabled by default due to compatibility issues on some CPU builds.
- Concurrency is limited to 1 by default because Paddle sessions are not thread-safe.
- Lines output is capped to 80 entries to keep payloads manageable.
- Confidence is capped at medium to avoid overstating accuracy before calibration.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and remedies:
- PaddleOCR not installed or import fails: EngineError raised; check installation and environment variables.
- PaddleOCR initialization fails: EngineError with model/device details; verify models and device settings.
- Unexpected PaddleOCR result shape: EngineContractError; indicates adapter needs updating for new versions.
- Empty or invalid image: ValueError from preprocessing; ensure valid JPEG/PNG/WebP and within size limits.
- Blank or faded covers: Not errors; return low confidence with blank_cover reason.
- Unknown document type: Returns UNKNOWN with review reasons; consider training classifier or adding keywords.
- Spacing uncertain: Free-text values not fully segmented; review panel shows raw text and flags spacing_uncertain.

Operational tips:
- Use POST /warmup to preload models before scanning.
- Inspect /health for engine name, version, models, device, and maxDimension.
- Validate responses against schema; extra fields will fail loudly.
- For debugging accuracy, examine lines payload (boxes, scores, rotation) and fieldEvidence lineIds.

**Section sources**
- [paddle_engine.py:33-49](file://engine/paddle_engine.py#L33-L49)
- [paddle_engine.py:150-184](file://engine/paddle_engine.py#L150-L184)
- [paddle_engine.py:200-234](file://engine/paddle_engine.py#L200-L234)
- [preprocess.py:35-60](file://engine/preprocess.py#L35-L60)
- [api.py:28-90](file://engine/api.py#L28-L90)
- [confidence.py:38-104](file://engine/confidence.py#L38-L104)
- [test_pipeline.py:174-190](file://engine/tests/test_pipeline.py#L174-L190)

## Conclusion
The OCR text recognition layer integrates PaddleOCR with a robust adapter that preserves geometry, maps image coordinates to logical line structures, and produces structured LineSet objects. Downstream components perform deterministic field extraction and confidence assessment, ensuring traceability through evidence and clear review reasons. The system supports both real and fake engines, offers performance controls, and provides comprehensive error handling and debugging support.

[No sources needed since this section summarizes without analyzing specific files]