# LineSet Processing and Text Layout

<cite>
**Referenced Files in This Document**
- [lineset.py](file://engine/lineset.py)
- [paddle_engine.py](file://engine/paddle_engine.py)
- [preprocess.py](file://engine/preprocess.py)
- [extract.py](file://engine/extract.py)
- [pipeline.py](file://engine/pipeline.py)
- [api.py](file://engine/api.py)
- [normalize.py](file://engine/normalize.py)
- [classify.py](file://engine/classify.py)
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

## Introduction
This document explains how OCR output is converted into structured LineSet objects, how lines are grouped into visual rows, how spatial relationships between text regions are used for classification and field extraction, and how page rotation detection flows through the pipeline. It also documents LineSet methods for accessing lines, spacing calculations, coordinate transformations, and provides examples of LineSet manipulation, debugging text layout issues, and understanding how spatial information aids downstream tasks.

## Project Structure
The LineSet-centric processing lives primarily in the engine module:
- Preprocessing converts uploaded images to a format suitable for PaddleOCR.
- The Paddle adapter reads images and produces LineSet objects with geometry.
- Classification and extraction consume LineSet views (spaced and squashed) and use line IDs and boxes for evidence and adjacency logic.
- The pipeline orchestrates these steps and returns a response payload that includes LineSet-derived data such as raw text, lines, and engine metadata including page rotation.

```mermaid
graph TB
A["API /process"] --> B["Pipeline.process_image"]
B --> C["Preprocess.preprocess"]
C --> D["PaddleEngine.read"]
D --> E["LineSet.from_rows"]
E --> F["Classification.classify"]
F --> G["Extraction.read_fields"]
G --> H["Pipeline.build_result"]
H --> I["API response"]
```

**Diagram sources**
- [api.py:59-90](file://engine/api.py#L59-L90)
- [pipeline.py:62-85](file://engine/pipeline.py#L62-L85)
- [preprocess.py:35-60](file://engine/preprocess.py#L35-L60)
- [paddle_engine.py:200-234](file://engine/paddle_engine.py#L200-L234)
- [lineset.py:132-174](file://engine/lineset.py#L132-L174)
- [classify.py:100-131](file://engine/classify.py#L100-L131)
- [extract.py:141-163](file://engine/extract.py#L141-L163)
- [pipeline.py:88-163](file://engine/pipeline.py#L88-L163)

**Section sources**
- [api.py:1-126](file://engine/api.py#L1-L126)
- [pipeline.py:1-164](file://engine/pipeline.py#L1-L164)
- [preprocess.py:1-61](file://engine/preprocess.py#L1-L61)
- [paddle_engine.py:1-292](file://engine/paddle_engine.py#L1-L292)
- [lineset.py:1-200](file://engine/lineset.py#L1-L200)
- [classify.py:1-222](file://engine/classify.py#L1-L222)
- [extract.py:1-449](file://engine/extract.py#L1-L449)

## Core Components
- LineSet and TextLine: Geometry-preserving container for one page’s recognized text. Provides spaced and squashed views, line access by ID, aggregate signals (mean score, low share, blank), and construction from rows with row grouping and left-to-right ordering.
- PaddleEngine: Adapter that calls PaddleOCR, normalizes results, detects page rotation, and builds LineSet via from_rows.
- Preprocess: Image normalization, EXIF orientation handling, resizing, contrast enhancement, and conversion to BGR array for PaddleOCR.
- Classify: Uses both spaced and squashed views to match rules and optional trained classifier; returns line IDs for evidence.
- Extract: Deterministic field extraction using regexes and geometry-based label adjacency; uses squashed view and line IDs to record evidence and handle re-spacing.
- Pipeline: Orchestrates preprocessing, reading, classification, extraction, assessment, and result building; includes LineSet-derived fields like rawCoverText, lines, and engine metadata.

Key responsibilities:
- Convert OCR polygons and scores into ordered, grouped lines with geometry.
- Provide two text views: spaced (human-readable) and squashed (A-Z0-9 only).
- Support line lookup by ID and mapping from squashed index to line.
- Compute aggregate confidence signals and detect blank pages.
- Group lines into visual rows based on median height and vertical proximity.
- Preserve page rotation and image dimensions for downstream usage.

**Section sources**
- [lineset.py:31-179](file://engine/lineset.py#L31-L179)
- [paddle_engine.py:115-234](file://engine/paddle_engine.py#L115-L234)
- [preprocess.py:22-60](file://engine/preprocess.py#L22-L60)
- [classify.py:100-131](file://engine/classify.py#L100-L131)
- [extract.py:141-163](file://engine/extract.py#L141-L163)
- [pipeline.py:62-163](file://engine/pipeline.py#L62-L163)

## Architecture Overview
The pipeline transforms an uploaded image into a validated DocumentResult. LineSet is the central object carrying geometry and text across classification and extraction. Page rotation is detected by the OCR engine and propagated into the response.

```mermaid
sequenceDiagram
participant Client as "Client"
participant API as "FastAPI Router"
participant Pipeline as "Pipeline"
participant Preprocess as "Preprocess"
participant Engine as "PaddleEngine"
participant LineSet as "LineSet"
participant Classify as "Classify"
participant Extract as "Extract"
Client->>API : POST /process (image + schemas)
API->>Pipeline : process_image(image_bytes, schemas)
Pipeline->>Preprocess : preprocess(image_bytes)
Preprocess-->>Pipeline : BGR numpy array
Pipeline->>Engine : read(array)
Engine->>Engine : _load() and predict()
Engine->>LineSet : from_rows(rows, width, height, page_rotation)
LineSet-->>Engine : LineSet(spaced, squashed, lines, rotation)
Engine-->>Pipeline : LineSet
Pipeline->>Classify : classify(lineset, schemas)
Classify-->>Pipeline : Classification(document_type, confidence, line_ids)
Pipeline->>Extract : read_fields(lineset, document_type)
Extract-->>Pipeline : Extraction(fields, evidence, uncertain_spacing)
Pipeline->>Pipeline : build_result(lineset, ...)
Pipeline-->>API : DocumentResult payload
API-->>Client : JSON response
```

**Diagram sources**
- [api.py:59-90](file://engine/api.py#L59-L90)
- [pipeline.py:62-163](file://engine/pipeline.py#L62-L163)
- [preprocess.py:35-60](file://engine/preprocess.py#L35-L60)
- [paddle_engine.py:200-234](file://engine/paddle_engine.py#L200-L234)
- [lineset.py:132-174](file://engine/lineset.py#L132-L174)
- [classify.py:100-131](file://engine/classify.py#L100-L131)
- [extract.py:141-163](file://engine/extract.py#L141-L163)

## Detailed Component Analysis

### LineSet and TextLine
LineSet encapsulates a page’s recognized text with geometry. TextLine holds id, text, score, box, and rotation. Two derived views are provided:
- spaced: newline-separated original text per line.
- squashed: uppercase alphanumeric-only string plus a map from each character index back to its owning line id.

Construction from rows groups lines into visual rows using a bucket derived from the median line height and a fraction constant, then sorts within each row by x-coordinate. Boxes are normalized from either corner polygons or (x0,y0,x1,y1) tuples. Aggregate signals include mean_score, low_share, and blank detection.

```mermaid
classDiagram
class TextLine {
+int id
+string text
+float score
+tuple box
+float rotation
+height() int
+width() int
+as_dict() dict
}
class LineSet {
+TextLine[] lines
+int width
+int height
+float page_rotation
+spaced() string
+squashed() string
+line(line_id) TextLine|None
+line_for_squash_index(index) TextLine|None
+mean_score() float
+low_share() float
+blank() bool
+from_rows(rows, width, height, page_rotation) LineSet
+to_dicts(limit) dict[]
}
LineSet --> TextLine : "contains"
```

**Diagram sources**
- [lineset.py:31-179](file://engine/lineset.py#L31-L179)

Key behaviors:
- Row grouping: Uses median height multiplied by ROW_BUCKET_FRACTION to bucket y-coordinates, ensuring visually aligned boxes form one row.
- Left-to-right ordering: Within each row, sort by x-coordinate.
- Box normalization: Accepts polygon corners or precomputed bounding boxes; computes min/max coordinates.
- Views: spaced joins line.text with newlines; squashed concatenates uppercase alphanumeric characters and tracks ownership via _squash_map.
- Accessors: line_by_id and line_for_squash_index enable geometry-aware lookups.
- Aggregates: mean_score averages confidences; low_share counts lines below threshold; blank checks empty text and low confidence.

Coordinate transformations:
- Boxes are stored as (x0, y0, x1, y1) integers. Width and height are computed from box differences. Rotation is carried per line and set from page_rotation during construction.

Spacing calculations:
- ROW_BUCKET_FRACTION controls vertical tolerance for grouping lines into rows.
- squashed removes separators to support code-shaped matching; spaced preserves human-readable layout.

Examples of LineSet manipulation:
- Build from rows: Use from_rows with (text, score, polygon) tuples, providing width, height, and page_rotation.
- Access lines: Use line(id) to retrieve a specific TextLine.
- Map squashed indices: Use line_for_squash_index(i) to find which line owns a given squashed character position.
- Export for API: Use to_dicts(limit=80) to cap payload size while preserving page order.

**Section sources**
- [lineset.py:25-28](file://engine/lineset.py#L25-L28)
- [lineset.py:31-57](file://engine/lineset.py#L31-L57)
- [lineset.py:59-129](file://engine/lineset.py#L59-L129)
- [lineset.py:132-179](file://engine/lineset.py#L132-L179)
- [lineset.py:182-200](file://engine/lineset.py#L182-L200)

### PaddleEngine and Page Rotation Detection
PaddleEngine lazily loads PaddleOCR, configures document and textline orientation classifiers, and runs inference. It extracts rec_texts, rec_scores, and polygons, and determines page_rotation from the document orientation classifier when available.

```mermaid
flowchart TD
Start(["read(image)"]) --> Load["_load() PaddleOCR"]
Load --> Predict["ocr.predict(input=image)"]
Predict --> Iterate["Iterate results"]
Iterate --> Payload["_payload(result)"]
Payload --> Rotation["_page_rotation(payload)"]
Rotation --> Rows["Build rows (text, score, polygon)"]
Rows --> HeightWidth["Compute height, width"]
HeightWidth --> FromRows["LineSet.from_rows(rows, width, height, page_rotation)"]
FromRows --> End(["Return LineSet"])
```

**Diagram sources**
- [paddle_engine.py:200-234](file://engine/paddle_engine.py#L200-L234)
- [paddle_engine.py:248-291](file://engine/paddle_engine.py#L248-L291)

Page rotation detection:
- _page_rotation inspects multiple keys ("doc_preprocessor_res", "doc_preprocessor", "preprocessor") and angle fields ("angle", "rotate_angle", "rotation"). Returns the first numeric angle found, else 0.0.

Contract resilience:
- _payload handles different PaddleOCR result shapes (mapping vs attributes) and raises EngineContractError if unreadable.

**Section sources**
- [paddle_engine.py:115-184](file://engine/paddle_engine.py#L115-L184)
- [paddle_engine.py:200-234](file://engine/paddle_engine.py#L200-L234)
- [paddle_engine.py:248-291](file://engine/paddle_engine.py#L248-L291)

### Preprocess: Image Normalization
Preprocess decodes images, honors EXIF orientation, resizes to a bounded dimension, enhances contrast, and converts to BGR uint8 array expected by PaddleOCR detectors.

Key points:
- max_dimension reads environment variable ENGINE_MAX_DIMENSION with defaults and minimum bounds.
- Thumbnail resizing uses LANCZOS resampling.
- Autocontrast and slight contrast enhancement improve recognition quality.
- Channel swap ensures contiguous buffer for detector.

**Section sources**
- [preprocess.py:22-60](file://engine/preprocess.py#L22-L60)

### Classification Using LineSet Views
Classification uses both spaced and squashed views to match built-in rules and custom schema keywords. It returns line IDs for evidence and supports an optional linear model fallback gated by decision score and margin thresholds.

```mermaid
flowchart TD
Start(["classify(lineset, schemas)"]) --> Blank{"lineset.blank?"}
Blank --> |Yes| Unknown["Return UNKNOWN, 0.0, []"]
Blank --> |No| Spaced["Match rules on spaced"]
Spaced --> MatchedSpaced{"Any match?"}
MatchedSpaced --> |Yes| ReturnSpaced["Return Classification with line_ids"]
MatchedSpaced --> |No| Squashed["Match rules on squashed"]
Squashed --> MatchedSquashed{"Any match?"}
MatchedSquashed --> |Yes| ReturnSquashed["Return Classification with line_ids"]
MatchedSquashed --> |No| Custom["Custom matches from schemas"]
Custom --> OneCustom{"Exactly one custom?"}
OneCustom --> |Yes| ReturnCustom["Return Classification with line_ids"]
OneCustom --> |No| Fallback["Linear fallback (optional)"]
Fallback --> Gate{"Gate passes?"}
Gate --> |Yes| ReturnModel["Return Classification from_model=True"]
Gate --> |No| ReturnUnknown["Return UNKNOWN, 0.0, []"]
```

**Diagram sources**
- [classify.py:100-131](file://engine/classify.py#L100-L131)
- [classify.py:158-200](file://engine/classify.py#L158-L200)

Evidence mapping:
- _lines_for and _lines_for_squash map matched spans to line ids using squashed view and LineSet.line_for_squash_index.

**Section sources**
- [classify.py:100-131](file://engine/classify.py#L100-L131)
- [classify.py:134-155](file://engine/classify.py#L134-L155)
- [classify.py:158-200](file://engine/classify.py#L158-L200)
- [classify.py:203-221](file://engine/classify.py#L203-L221)

### Field Extraction and Label Adjacency
Extraction uses regex patterns and geometry-aware label adjacency to recover values even when spacing is lost. It records evidence with line IDs and flags uncertain spacing when lexicon segmentation fails.

Label adjacency algorithm:
- For a label needle, check same-line colon tail.
- Otherwise, scan up to three following lines; skip empty lines and labels; strip leading colon if present; return value and owning line id.

```mermaid
flowchart TD
Start(["label_adjacent_value(lineset, needle)"]) --> FindLabel["Find line where needle in squash(line.text)"]
FindLabel --> HasColon{"Same line has ':'?"}
HasColon --> |Yes| Tail["Extract tail after ':', clean, verify not label"]
Tail --> ReturnTail["Return tail and [line.id]"]
HasColon --> |No| ScanNext["Scan next 1..3 lines"]
ScanNext --> Empty{"Line empty?"}
Empty --> |Yes| NextLine["Continue scanning"]
Empty --> |No| LeadingColon{"Value starts with ':'?"}
LeadingColon --> |Yes| StripColon["Strip leading ':' and clean"]
StripColon --> LooksLabel{"Looks like label?"}
LooksLabel --> |Yes| Break["Break (next label)"]
LooksLabel --> |No| ReturnFollowing["Return value and [following.id]"]
LeadingColon --> |No| LooksLabel2{"Looks like label?"}
LooksLabel2 --> |Yes| Break2["Break (next label)"]
LooksLabel2 --> |No| ReturnFollowing2["Return value and [following.id]"]
```

**Diagram sources**
- [extract.py:405-436](file://engine/extract.py#L405-L436)

Re-spacing:
- respace_value segments capital runs using a lexicon; uncertain flag indicates unsegmentable tokens.

Evidence recording:
- record(field_name, rule, line_ids) stores line IDs for each field, enabling review UI to highlight source lines.

**Section sources**
- [extract.py:141-163](file://engine/extract.py#L141-L163)
- [extract.py:405-436](file://engine/extract.py#L405-L436)
- [extract.py:444-449](file://engine/extract.py#L444-L449)

### Pipeline Orchestration and Result Building
Pipeline ties together preprocessing, reading, classification, extraction, and assessment. It constructs a response payload including:
- Raw cover text (spaced)
- Lines (capped)
- Confidence and reasons
- Field evidence and scores
- Engine metadata including pageRotation, width, height

```mermaid
sequenceDiagram
participant P as "Pipeline"
participant L as "LineSet"
participant C as "Classify"
participant X as "Extract"
participant R as "Response"
P->>L : read(image)
P->>C : classify(L, schemas)
C-->>P : Classification
P->>X : read_fields(L, document_type)
X-->>P : Extraction
P->>R : build_result(L, engine_info, engine_ms)
R-->>P : DocumentResult
```

**Diagram sources**
- [pipeline.py:62-163](file://engine/pipeline.py#L62-L163)

**Section sources**
- [pipeline.py:62-163](file://engine/pipeline.py#L62-L163)

## Dependency Analysis
LineSet depends on geometry normalization helpers and provides views consumed by classification and extraction. PaddleEngine depends on preprocess and produces LineSet. Pipeline composes all components and exposes them via FastAPI.

```mermaid
graph TB
Preprocess["Preprocess"] --> PaddleEngine["PaddleEngine"]
PaddleEngine --> LineSet["LineSet"]
LineSet --> Classify["Classify"]
LineSet --> Extract["Extract"]
Classify --> Pipeline["Pipeline"]
Extract --> Pipeline
Pipeline --> API["API"]
```

**Diagram sources**
- [preprocess.py:35-60](file://engine/preprocess.py#L35-L60)
- [paddle_engine.py:200-234](file://engine/paddle_engine.py#L200-L234)
- [lineset.py:132-179](file://engine/lineset.py#L132-L179)
- [classify.py:100-131](file://engine/classify.py#L100-L131)
- [extract.py:141-163](file://engine/extract.py#L141-L163)
- [pipeline.py:62-163](file://engine/pipeline.py#L62-L163)
- [api.py:59-90](file://engine/api.py#L59-L90)

**Section sources**
- [preprocess.py:1-61](file://engine/preprocess.py#L1-L61)
- [paddle_engine.py:1-292](file://engine/paddle_engine.py#L1-L292)
- [lineset.py:1-200](file://engine/lineset.py#L1-L200)
- [classify.py:1-222](file://engine/classify.py#L1-L222)
- [extract.py:1-449](file://engine/extract.py#L1-L449)
- [pipeline.py:1-164](file://engine/pipeline.py#L1-L164)
- [api.py:1-126](file://engine/api.py#L1-L126)

## Performance Considerations
- Lazy loading: PaddleEngine defers model loading until first read; health endpoints avoid heavy initialization.
- Dimension bound: Preprocess caps long side to prevent memory spikes; accuracy measured at 1600 px ceiling.
- Row grouping: Median-based bucketing avoids expensive geometric clustering; simple rounding and sorting.
- Payload capping: to_dicts limits lines returned to reduce response size.
- MKLDNN toggle: Environment-controlled to balance speed and compatibility on CPU builds.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and diagnostics:
- Contract errors: If PaddleOCR result shape changes, EngineContractError is raised; update adapter paths in _payload.
- Blank pages: LineSet.blank returns True when no text or all low-confidence; pipeline treats this as low confidence rather than failure.
- Low confidence: mean_score and low_share help assess quality; reviewReasons include low_confidence flags.
- Uncertain spacing: When lexicon cannot segment a token, uncertain_spacing marks fields; review panel can correct.
- Page rotation: Ensure _page_rotation keys exist; otherwise rotation remains 0.0; verify document orientation classifier enabled.

Debugging tips:
- Inspect LineSet.spaced and LineSet.squashed to understand spacing behavior.
- Use LineSet.to_dicts(limit) to inspect boxes and scores for problematic lines.
- Check engine info and last_ms for timing; warm endpoint preloads models.
- Validate preprocessing parameters via max_dimension and environment variables.

**Section sources**
- [paddle_engine.py:47-49](file://engine/paddle_engine.py#L47-L49)
- [paddle_engine.py:248-291](file://engine/paddle_engine.py#L248-L291)
- [lineset.py:107-129](file://engine/lineset.py#L107-L129)
- [lineset.py:176-179](file://engine/lineset.py#L176-L179)
- [pipeline.py:107-140](file://engine/pipeline.py#L107-L140)
- [preprocess.py:26-32](file://engine/preprocess.py#L26-L32)

## Conclusion
LineSet is the geometry-preserving backbone of the OCR pipeline, enabling robust classification and extraction despite inconsistent spacing and rotated pages. Its spaced and squashed views, row grouping, and line-level evidence make it possible to recover meaningful fields and provide actionable review signals. PaddleEngine supplies page rotation and normalized boxes, while preprocess ensures consistent input. Together, these components deliver reliable, debuggable text layout analysis for document processing.

[No sources needed since this section summarizes without analyzing specific files]