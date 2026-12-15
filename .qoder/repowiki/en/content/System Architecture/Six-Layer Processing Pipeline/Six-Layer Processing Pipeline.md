# Six-Layer Processing Pipeline

<cite>
**Referenced Files in This Document**
- [pipeline.py](file://engine/pipeline.py)
- [preprocess.py](file://engine/preprocess.py)
- [paddle_engine.py](file://engine/paddle_engine.py)
- [lineset.py](file://engine/lineset.py)
- [classify.py](file://engine/classify.py)
- [extract.py](file://engine/extract.py)
- [confidence.py](file://engine/confidence.py)
- [normalize.py](file://engine/normalize.py)
- [schema.py](file://engine/schema.py)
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
This document explains the six-layer document processing pipeline that turns an uploaded cover image into a validated, review-ready result. The layers are:

1. Image preprocessing
2. OCR text recognition
3. LineSet processing
4. Classification rules
5. Field extraction
6. Confidence assessment

The pipeline is strictly sequential. Each stage has one responsibility and passes structured data to the next. Errors are handled explicitly at each boundary so that a real failure is never confused with a low-confidence result. A fake engine can be swapped in without changing any downstream code, which makes testing and debugging deterministic.

## Project Structure
The relevant implementation lives under `engine`. The pipeline orchestrates the stages, while each module owns one layer of logic.

```mermaid
graph TB
A["Image bytes"] --> B["Preprocess<br/>decode, orient, resize, normalise"]
B --> C["Engine.read<br/>PaddleOCR or FakeEngine"]
C --> D["LineSet<br/>geometry-preserving lines"]
D --> E["Classify<br/>rules, custom keywords, optional model"]
E --> F["Extract<br/>label adjacency, lexicon re-spacing"]
F --> G["Assess<br/>per-field confidence and reasons"]
G --> H["DocumentResult<br/>Pydantic validation"]
```

**Diagram sources**
- [pipeline.py:62-163](file://engine/pipeline.py#L62-L163)
- [preprocess.py:35-60](file://engine/preprocess.py#L35-L60)
- [paddle_engine.py:115-234](file://engine/paddle_engine.py#L115-L234)
- [lineset.py:59-179](file://engine/lineset.py#L59-L179)
- [classify.py:100-131](file://engine/classify.py#L100-L131)
- [extract.py:141-163](file://engine/extract.py#L141-L163)
- [confidence.py:38-104](file://engine/confidence.py#L38-L104)
- [schema.py:40-72](file://engine/schema.py#L40-L72)

**Section sources**
- [pipeline.py:1-164](file://engine/pipeline.py#L1-L164)
- [preprocess.py:1-61](file://engine/preprocess.py#L1-L61)
- [paddle_engine.py:1-292](file://engine/paddle_engine.py#L1-L292)
- [lineset.py:1-200](file://engine/lineset.py#L1-L200)
- [classify.py:1-222](file://engine/classify.py#L1-L222)
- [extract.py:1-449](file://engine/extract.py#L1-L449)
- [confidence.py:1-164](file://engine/confidence.py#L1-L164)
- [normalize.py:1-163](file://engine/normalize.py#L1-L163)
- [schema.py:1-72](file://engine/schema.py#L1-L72)

## Core Components
The pipeline is orchestrated by two functions:

- `process_image` accepts raw image bytes, runs preprocessing, calls the OCR engine, and delegates the rest to `build_result`.
- `build_result` performs classification, field extraction, confidence assessment, and schema validation.

Key responsibilities:

| Layer | Module | Responsibility | Input | Output |
|---|---|---|---|---|
| Preprocessing | `preprocess.py` | Decode, EXIF orientation, resize, contrast normalisation | Image bytes | NumPy BGR array |
| Recognition | `paddle_engine.py` | Load PaddleOCR or use `FakeEngine`, return geometry-aware rows | NumPy array | `LineSet` |
| LineSet | `lineset.py` | Group boxes into visual rows, provide spaced/squashed views | Rows from engine | `LineSet` with geometry |
| Classification | `classify.py` | Match built-in and custom rules, optional linear fallback | `LineSet`, schemas | `Classification` |
| Extraction | `extract.py` | Read title, unit, series, date, volume using labels and geometry | `LineSet`, document type | `Extraction` |
| Assessment | `confidence.py` | Compute per-field scores and overall rating | `Extraction`, `LineSet`, type info | `Assessment` |
| Schema | `schema.py` | Validate final payload shape | Raw dict | `DocumentResult` |

**Section sources**
- [pipeline.py:62-163](file://engine/pipeline.py#L62-L163)
- [preprocess.py:35-60](file://engine/preprocess.py#L35-L60)
- [paddle_engine.py:67-113](file://engine/paddle_engine.py#L67-L113)
- [lineset.py:59-179](file://engine/lineset.py#L59-L179)
- [classify.py:54-131](file://engine/classify.py#L54-L131)
- [extract.py:130-163](file://engine/extract.py#L130-L163)
- [confidence.py:31-104](file://engine/confidence.py#L31-L104)
- [schema.py:40-72](file://engine/schema.py#L40-L72)

## Architecture Overview
The pipeline follows a strict sequential flow. There is no retry loop and no second inference pass. A failure must be a genuine error, such as an unreadable image or an engine load problem. Low confidence is not a failure; it produces review reasons instead.

```mermaid
sequenceDiagram
participant Caller as "Caller"
participant Pipeline as "pipeline.process_image"
participant Pre as "preprocess.preprocess"
participant Engine as "Engine.read"
participant Build as "pipeline.build_result"
participant Classify as "classify.classify"
participant Extract as "extract.read_fields"
participant Assess as "confidence.assess"
participant Schema as "schema.DocumentResult"
Caller->>Pipeline : "image_bytes"
Pipeline->>Pre : "normalise image"
Pre-->>Pipeline : "BGR array"
Pipeline->>Engine : "read(array)"
Engine-->>Pipeline : "LineSet"
Pipeline->>Build : "LineSet + metadata"
Build->>Classify : "classify(lineset, schemas)"
Classify-->>Build : "document_type, confidence, line_ids"
Build->>Extract : "read_fields(lineset, document_type)"
Extract-->>Build : "Extraction"
Build->>Assess : "assess(extraction, lineset, type, line_ids)"
Assess-->>Build : "Assessment"
Build->>Schema : "validate payload"
Schema-->>Caller : "DocumentResult"
```

**Diagram sources**
- [pipeline.py:62-163](file://engine/pipeline.py#L62-L163)
- [preprocess.py:35-60](file://engine/preprocess.py#L35-L60)
- [paddle_engine.py:200-234](file://engine/paddle_engine.py#L200-L234)
- [classify.py:100-131](file://engine/classify.py#L100-L131)
- [extract.py:141-163](file://engine/extract.py#L141-L163)
- [confidence.py:38-104](file://engine/confidence.py#L38-L104)
- [schema.py:40-72](file://engine/schema.py#L40-L72)

## Detailed Component Analysis

### Layer 1: Image Preprocessing
Preprocessing decodes the upload, applies EXIF orientation, resizes to a bounded dimension, and normalises contrast. It returns a contiguous BGR NumPy array expected by the detector.

Important behaviors:
- Decoding failures raise a clear value error rather than producing an empty page.
- Maximum dimension is configurable through an environment variable, with a minimum floor.
- Auto-contrast and slight contrast enhancement improve detection robustness.

```mermaid
flowchart TD
Start(["Input image bytes"]) --> Open["Open with Pillow"]
Open --> Orient["Apply EXIF transpose and convert to RGB"]
Orient --> Resize{"Max dimension exceeded?"}
Resize --> |Yes| Thumbnail["Resize with LANCZOS"]
Resize --> |No| Contrast["Auto-contrast and enhance contrast"]
Thumbnail --> Contrast
Contrast --> Array["Convert to NumPy uint8"]
Array --> Swap["Swap RGB to BGR and copy"]
Swap --> End(["Return BGR array"])
```

**Diagram sources**
- [preprocess.py:35-60](file://engine/preprocess.py#L35-L60)

**Section sources**
- [preprocess.py:1-61](file://engine/preprocess.py#L1-L61)

### Layer 2: OCR Text Recognition
The recognition layer implements an `Engine` protocol with two implementations:

- `PaddleEngine`: lazy loads PaddleOCR, supports document and textline orientation, records timing, and converts results into rows.
- `FakeEngine`: deterministic fixture reader used by tests and by `ENGINE_FAKE=1`.

Errors:
- Import or initialisation failures raise `EngineError`.
- Unexpected result shapes raise `EngineContractError`.
- Inference failures raise `EngineError`.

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
- [paddle_engine.py:115-234](file://engine/paddle_engine.py#L115-L234)

**Section sources**
- [paddle_engine.py:1-292](file://engine/paddle_engine.py#L1-L292)

### Layer 3: LineSet Processing
`LineSet` preserves geometry for every recognised box. It groups boxes into visual rows, provides a readable spaced view, and a squashed alphanumeric view used by rules. It also exposes aggregate signals such as mean score, low-score share, and blank detection.

Key operations:
- `from_rows` builds ordered lines from `(text, score, polygon)` tuples.
- `spaced` joins visible text by newline.
- `squashed` removes separators and maps characters back to line ids.
- `to_dicts` caps and orders output for the API payload.

```mermaid
classDiagram
class TextLine {
+id int
+text str
+score float
+box tuple
+rotation float
+height int
+width int
+as_dict() dict
}
class LineSet {
+lines list
+width int
+height int
+page_rotation float
+spaced str
+squashed str
+mean_score float
+low_share float
+blank bool
+from_rows(rows, width, height, page_rotation) LineSet
+line(line_id) TextLine
+line_for_squash_index(index) TextLine
+to_dicts(limit) list
}
LineSet --> TextLine : "contains"
```

**Diagram sources**
- [lineset.py:31-179](file://engine/lineset.py#L31-L179)

**Section sources**
- [lineset.py:1-200](file://engine/lineset.py#L1-L200)

### Layer 4: Classification Rules
Classification runs two rule passes over the same cover:

1. Word-anchored patterns against the spaced view.
2. Tight capital-run patterns against the squashed view.

Custom document types are matched by configured keywords. If no rule matches, an optional trained classifier may answer when its decision margin clears a measured gate. A rule hit is treated as evidence; a model label is marked as a guess and always requires review.

```mermaid
flowchart TD
Start(["LineSet"]) --> Blank{"Blank?"}
Blank --> |Yes| Unknown["UNKNOWN, confidence 0"]
Blank --> |No| SpacedRules["Match spaced rules"]
SpacedRules --> SpacedHit{"Any match?"}
SpacedHit --> |Yes| RuleVerdict["Rule verdict with line ids"]
SpacedHit --> |No| SquashedRules["Match squashed rules"]
SquashedRules --> SquashedHit{"Any match?"}
SquashedHit --> |Yes| SquashedVerdict["Squashed rule verdict"]
SquashedHit --> |No| Custom["Match custom keywords"]
Custom --> CustomCount{"Exactly one custom?"}
CustomCount --> |Yes| CustomVerdict["Custom verdict"]
CustomCount --> |No| ModelFallback["Optional linear model gate"]
ModelFallback --> ModelHit{"Clear margin?"}
ModelHit --> |Yes| ModelVerdict["Model verdict, from_model=True"]
ModelHit --> |No| Unknown
```

**Diagram sources**
- [classify.py:100-131](file://engine/classify.py#L100-L131)
- [classify.py:158-200](file://engine/classify.py#L158-L200)

**Section sources**
- [classify.py:1-222](file://engine/classify.py#L1-L222)

### Layer 5: Field Extraction
Field extraction uses deterministic rules plus geometry-aware label adjacency. Free-text values that arrive as condensed capitals are re-spaced through a lexicon. Uncertainty is recorded when spacing cannot be recovered.

Fields extracted:
- `title`
- `unitCode`
- `seriesCode`
- `dateCoverage`
- `volumeInfo`

Special handling includes:
- Date parsing with support for fused day ranges.
- Fund code normalisation and glyph repair.
- Volume stamp markers and file indicators.
- Label adjacency for project name and contract number.

```mermaid
flowchart TD
Start(["LineSet", "document_type"]) --> Fold["Fold digits and load lexicon"]
Fold --> Date["_read_date"]
Fold --> Series["_read_series"]
Fold --> Unit["_read_unit"]
Fold --> Title["_read_title"]
Fold --> Volume["_volume_info"]
Date --> Evidence["Record evidence and uncertain spacing"]
Series --> Evidence
Unit --> Evidence
Title --> Evidence
Volume --> Evidence
Evidence --> End(["Extraction"])
```

**Diagram sources**
- [extract.py:141-163](file://engine/extract.py#L141-L163)
- [extract.py:169-317](file://engine/extract.py#L169-L317)
- [extract.py:343-449](file://engine/extract.py#L343-L449)

**Section sources**
- [extract.py:1-449](file://engine/extract.py#L1-L449)
- [normalize.py:1-163](file://engine/normalize.py#L1-L163)

### Layer 6: Confidence Assessment
Confidence assessment combines three signals:

- Recogniser score on the source line.
- Whether the rule is exact or heuristic.
- Whether free-text spacing was certain.

The overall rating is deliberately capped at medium until blind-set calibration exists. Required fields and missing stamps produce explicit review reasons.

```mermaid
flowchart TD
Start(["Extraction", "LineSet", "type", "type_line_ids"]) --> Blank{"Blank cover?"}
Blank --> |Yes| LowBlank["low, reason: blank_cover"]
Blank --> |No| TypeCheck{"Type UNKNOWN or from_model?"}
TypeCheck --> |Yes| AddReasons["Add type-related reasons"]
TypeCheck --> |No| Fields["Score each field"]
AddReasons --> Fields
Fields --> Worst{"Worst line score or uncertain?"}
Worst --> |Yes| FieldLow["field score low, add reason"]
Worst --> |No| Heuristic{"Heuristic or below high score?"}
Heuristic --> |Yes| FieldMedium["field score medium"]
Heuristic --> |No| FieldHigh["field score high"]
FieldLow --> Overall["Compute overall confidence"]
FieldMedium --> Overall
FieldHigh --> Overall
Overall --> End(["Assessment"])
```

**Diagram sources**
- [confidence.py:38-104](file://engine/confidence.py#L38-L104)

**Section sources**
- [confidence.py:1-164](file://engine/confidence.py#L1-L164)

### Pipeline Orchestration and Stage Interfaces
The orchestration pattern is a fixed sequence with explicit error boundaries:

1. `process_image` calls `preprocess`.
2. It calls `reader.read`, catching only `EngineError`.
3. `build_result` calls `classify`, `read_fields`, and `assess`.
4. The payload is validated by `DocumentResult`.

Stage interfaces:

| Stage | Interface | Notes |
|---|---|---|
| Preprocess | Function taking bytes, returning NumPy array | Raises `ValueError` on decode failure |
| Engine | Protocol with `warm`, `read`, `info` | `PaddleEngine` or `FakeEngine` |
| LineSet | Geometry container with `spaced`, `squashed`, `to_dicts` | Used by all downstream stages |
| Classification | Returns `Classification` | Includes `from_model` flag |
| Extraction | Returns `Extraction` with evidence and uncertainty | Uses label adjacency and lexicon |
| Assessment | Returns `Assessment` with reasons and field scores | Caps overall confidence |
| Schema | Pydantic `DocumentResult` | Forbids extra keys |

**Section sources**
- [pipeline.py:62-163](file://engine/pipeline.py#L62-L163)
- [paddle_engine.py:67-113](file://engine/paddle_engine.py#L67-L113)
- [schema.py:40-72](file://engine/schema.py#L40-L72)

### How the Fake Engine Integrates
The fake engine satisfies the same `Engine` protocol as `PaddleEngine`. It returns deterministic rows and derives a `LineSet` exactly like production. When `ENGINE_FAKE=1`, `get_engine` returns `FakeEngine` with rows loaded from `ENGINE_FAKE_ROWS`. This allows the full HTTP and UI path to run without Paddle.

```mermaid
sequenceDiagram
participant App as "Application"
participant Pipeline as "get_engine / process_image"
participant Fake as "FakeEngine"
participant Lines as "LineSet.from_rows"
App->>Pipeline : "process_image(image_bytes)"
Pipeline->>Pipeline : "get_engine()"
alt ENGINE_FAKE enabled
Pipeline->>Fake : "read(preprocessed_array)"
Fake->>Lines : "from_rows(rows, width, height, rotation)"
Lines-->>Fake : "LineSet"
Fake-->>Pipeline : "LineSet"
else Production
Pipeline->>Pipeline : "PaddleEngine.read(...)"
end
```

**Diagram sources**
- [pipeline.py:30-60](file://engine/pipeline.py#L30-L60)
- [paddle_engine.py:78-113](file://engine/paddle_engine.py#L78-L113)

**Section sources**
- [pipeline.py:30-60](file://engine/pipeline.py#L30-L60)
- [paddle_engine.py:78-113](file://engine/paddle_engine.py#L78-L113)

### Examples of Custom Stage Implementations
A custom stage should follow the existing contracts:

- A custom OCR adapter should implement the `Engine` protocol and raise `EngineError` for load or inference problems.
- A custom classifier should accept a `LineSet` and return a `Classification` with `document_type`, `confidence`, `line_ids`, and `from_model`.
- A custom extractor should accept a `LineSet` and document type, populate `Extraction.fields`, record evidence, and mark uncertain spacing when needed.
- A custom assessor should accept `Extraction`, `LineSet`, document type, and type line ids, then return an `Assessment` with a capped confidence and human-readable reasons.

Tests demonstrate how to build fixtures and assert behavior without Paddle. See the test helpers that construct `LineSet` from rows and call `build_result`.

**Section sources**
- [paddle_engine.py:67-113](file://engine/paddle_engine.py#L67-L113)
- [classify.py:54-131](file://engine/classify.py#L54-L131)
- [extract.py:130-163](file://engine/extract.py#L130-L163)
- [confidence.py:31-104](file://engine/confidence.py#L31-L104)
- [test_pipeline.py:58-68](file://engine/tests/test_pipeline.py#L58-L68)
- [test_pipeline.py:269-323](file://engine/tests/test_pipeline.py#L269-L323)

## Dependency Analysis
The pipeline depends on well-defined modules. Downstream stages depend on `LineSet`, while classification and extraction depend on normalization utilities.

```mermaid
graph LR
Pre["preprocess.py"] --> Eng["paddle_engine.py"]
Eng --> LS["lineset.py"]
LS --> Cls["classify.py"]
LS --> Ext["extract.py"]
Cls --> Nrm["normalize.py"]
Ext --> Nrm
Cls --> LS
Ext --> LS
Ext --> Cls
Ass["confidence.py"] --> Ext
Ass --> LS
Pipe["pipeline.py"] --> Pre
Pipe --> Eng
Pipe --> Cls
Pipe --> Ext
Pipe --> Ass
Pipe --> Sch["schema.py"]
```

**Diagram sources**
- [pipeline.py:21-27](file://engine/pipeline.py#L21-L27)
- [classify.py:27-28](file://engine/classify.py#L27-L28)
- [extract.py:22-30](file://engine/extract.py#L22-L30)
- [confidence.py:18-19](file://engine/confidence.py#L18-L19)

**Section sources**
- [pipeline.py:21-27](file://engine/pipeline.py#L21-L27)
- [classify.py:27-28](file://engine/classify.py#L27-L28)
- [extract.py:22-30](file://engine/extract.py#L22-L30)
- [confidence.py:18-19](file://engine/confidence.py#L18-L19)

## Performance Considerations
- Preprocessing caps the long side to bound detection memory while preserving evaluated accuracy.
- PaddleOCR loading is lazy so health endpoints do not pay model cost.
- OneDNN is off by default because some CPU builds fail on the PP-OCRv5 graph; enable it where supported.
- Line output is capped to keep payloads small.
- The classifier gate avoids filing weak model guesses.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and where they surface:

| Symptom | Likely cause | Where to look |
|---|---|---|
| Upload rejected immediately | Image could not be decoded | `preprocess.preprocess` raises `ValueError` |
| Service reports engine unavailable | Paddle import or initialisation failed | `PaddleEngine._load` raises `EngineError` |
| Inference fails after warm-up | Paddle prediction raised | `PaddleEngine.read` raises `EngineError` |
| Adapter cannot read result shape | PaddleOCR version changed payload keys | `_payload` raises `EngineContractError` |
| Result contains no fields | Blank or very low-confidence page | `LineSet.blank`, `confidence.assess` |
| Wrong document type | No rule or keyword match, model gate did not clear | `classify.classify` |
| Free text still fused | Lexicon segmentation failed | `normalize.respace_value`, `extract.Extraction.uncertain_spacing` |
| Missing required field | Title not present | `confidence.assess` adds `field_missing:title` |
| Review reason about stamps | Only one volume stamp detected | `confidence._stamp_reasons` |

Debugging techniques:
- Use `ENGINE_FAKE=1` and `ENGINE_FAKE_ROWS` to reproduce behavior deterministically.
- Inspect `rawCoverText`, `lines`, `fieldEvidence`, and `reviewReasons` in the response.
- Run the pipeline against `LineSet.from_rows` with known texts to isolate rule behavior.
- Check `engine.ms`, `pageRotation`, `width`, and `height` to confirm geometry and timing.
- Verify `typeConfidence` and `from_model` to distinguish rule hits from model guesses.

**Section sources**
- [preprocess.py:44-48](file://engine/preprocess.py#L44-L48)
- [paddle_engine.py:150-184](file://engine/paddle_engine.py#L150-L184)
- [paddle_engine.py:200-234](file://engine/paddle_engine.py#L200-L234)
- [paddle_engine.py:248-269](file://engine/paddle_engine.py#L248-L269)
- [confidence.py:49-104](file://engine/confidence.py#L49-L104)
- [confidence.py:107-130](file://engine/confidence.py#L107-L130)
- [test_pipeline.py:338-349](file://engine/tests/test_pipeline.py#L338-L349)

## Conclusion
The six-layer pipeline separates concerns cleanly: preprocessing, recognition, geometry preservation, classification, extraction, and assessment. Each stage has a narrow contract, and errors are surfaced explicitly. The fake engine integrates through the same interface, enabling deterministic testing. The result is a predictable, review-oriented system that favors honest confidence reporting over silent mistakes.

[No sources needed since this section summarizes without analyzing specific files]