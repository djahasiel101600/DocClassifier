# OCR Processing Engine

<cite>
**Referenced Files in This Document**
- [pipeline.py](file://engine/pipeline.py)
- [paddle_engine.py](file://engine/paddle_engine.py)
- [preprocess.py](file://engine/preprocess.py)
- [lineset.py](file://engine/lineset.py)
- [classify.py](file://engine/classify.py)
- [extract.py](file://engine/extract.py)
- [confidence.py](file://engine/confidence.py)
- [normalize.py](file://engine/normalize.py)
- [lexicon.json](file://engine/lexicon.json)
- [schema.py](file://engine/schema.py)
- [api.py](file://engine/api.py)
- [app.py](file://engine/app.py)
- [dataset.py](file://engine/dataset.py)
- [train.py](file://engine/train.py)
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
This document explains the OCR processing engine that turns a cover image into a validated, auditable extraction result. The pipeline is deterministic after recognition: it does not call an AI model on every read. Instead, PaddleOCR with PP-OCRv5 models performs detection and recognition, and the remaining steps use rule-based classification, geometry-aware field extraction, and multi-factor confidence assessment.

The six-layer pipeline is:
1. Image preprocessing
2. OCR engine read
3. Line set construction
4. Rule-based classification
5. Field extraction
6. Confidence assessment and validation

Configuration supports swapping in a fake engine for testing, selecting PP-OCRv5 models, tuning performance, and debugging accuracy through evidence and review reasons.

## Project Structure
The engine lives under `engine/`. The HTTP surface is FastAPI; the core logic is split by responsibility:
- `app.py` creates the FastAPI application and loads environment variables.
- `api.py` exposes `/health`, `/warmup`, `/process`, `/train`, and `/lexicon`.
- `pipeline.py` orchestrates the fixed six-step flow.
- `paddle_engine.py` implements the `Engine` protocol, the real PaddleOCR adapter, and the deterministic `FakeEngine`.
- `preprocess.py` normalizes images before recognition.
- `lineset.py` preserves geometry and provides spaced and squashed text views.
- `classify.py` applies built-in and custom keyword rules, plus an optional trained classifier fallback.
- `extract.py` reads fields using regex, label adjacency, stamp markers, and lexicon-based re-spacing.
- `confidence.py` scores fields and produces review reasons.
- `normalize.py` folds digits, squashes text, and segments de-spaced runs.
- `lexicon.json` supplies words used by the re-spacing step.
- `schema.py` defines the response contract enforced by Pydantic.
- `dataset.py` assembles training data and rebuilds the lexicon from corrections.
- `train.py` trains the optional classifier and writes artifacts to `engine/models/`.

```mermaid
graph TB
App["FastAPI app<br/>engine/app.py"] --> Router["Routes<br/>engine/api.py"]
Router --> Pipeline["Process image<br/>engine/pipeline.py"]
Pipeline --> Preprocess["Preprocess image<br/>engine/preprocess.py"]
Pipeline --> Engine["Engine protocol<br/>engine/paddle_engine.py"]
Engine --> Paddle["PaddleEngine<br/>PP-OCRv5"]
Engine --> Fake["FakeEngine<br/>deterministic rows"]
Pipeline --> Lineset["LineSet<br/>engine/lineset.py"]
Pipeline --> Classify["Classification<br/>engine/classify.py"]
Pipeline --> Extract["Field extraction<br/>engine/extract.py"]
Pipeline --> Confidence["Confidence assessment<br/>engine/confidence.py"]
Extract --> Normalize["Normalization<br/>engine/normalize.py"]
Normalize --> Lexicon["Lexicon<br/>engine/lexicon.json"]
Pipeline --> Schema["Response schema<br/>engine/schema.py"]
```

**Diagram sources**
- [app.py:1-27](file://engine/app.py#L1-L27)
- [api.py:1-126](file://engine/api.py#L1-L126)
- [pipeline.py:1-164](file://engine/pipeline.py#L1-L164)
- [paddle_engine.py:1-292](file://engine/paddle_engine.py#L1-L292)
- [preprocess.py:1-61](file://engine/preprocess.py#L1-L61)
- [lineset.py:1-200](file://engine/lineset.py#L1-L200)
- [classify.py:1-222](file://engine/classify.py#L1-L222)
- [extract.py:1-449](file://engine/extract.py#L1-L449)
- [confidence.py:1-164](file://engine/confidence.py#L1-L164)
- [normalize.py:1-163](file://engine/normalize.py#L1-L163)
- [lexicon.json:1-146](file://engine/lexicon.json#L1-L146)
- [schema.py:1-72](file://engine/schema.py#L1-L72)

**Section sources**
- [app.py:1-27](file://engine/app.py#L1-L27)
- [api.py:1-126](file://engine/api.py#L1-L126)
- [pipeline.py:1-164](file://engine/pipeline.py#L1-L164)

## Core Components
- Engine protocol and implementations:
  - `Engine` protocol declares `warm()`, `read(image) -> LineSet`, and `info`.
  - `PaddleEngine` lazily loads PaddleOCR with PP-OCRv5 detection and recognition models, orientation classification, and device selection.
  - `FakeEngine` returns deterministic rows so tests and non-Paddle environments exercise the same downstream code.
- Preprocessing:
  - Decodes via Pillow, honors EXIF orientation, resizes to a bounded dimension, auto-contrast, and slight contrast enhancement.
- Line set:
  - Groups boxes into visual rows, orders left-to-right, tracks per-line score and box geometry, and provides spaced and squashed text views.
- Classification:
  - Two-pass rule matching over spaced and squashed text, custom keywords from schemas, and an optional trained classifier fallback gated by margin thresholds.
- Extraction:
  - Regex patterns, label adjacency using line geometry, stamp markers, fund normalization, and lexicon-driven re-spacing for free-text values.
- Confidence:
  - Per-field scoring based on line score, heuristic vs exact rule, spacing certainty, required fields, and volume stamp completeness. Overall rating is capped at medium until blind-set calibration exists.
- Schema:
  - Strict Pydantic model enforces the response contract and includes engine metadata, lines, evidence, and scores.

**Section sources**
- [paddle_engine.py:67-113](file://engine/paddle_engine.py#L67-L113)
- [paddle_engine.py:115-234](file://engine/paddle_engine.py#L115-L234)
- [preprocess.py:22-61](file://engine/preprocess.py#L22-L61)
- [lineset.py:31-179](file://engine/lineset.py#L31-L179)
- [classify.py:30-131](file://engine/classify.py#L30-L131)
- [extract.py:32-163](file://engine/extract.py#L32-L163)
- [confidence.py:21-104](file://engine/confidence.py#L21-L104)
- [schema.py:14-72](file://engine/schema.py#L14-L72)

## Architecture Overview
The HTTP layer delegates to the pipeline, which calls preprocess, then the selected engine, then classify, extract, assess, and finally validates against the schema. The engine can be swapped at runtime via an environment variable.

```mermaid
sequenceDiagram
participant Client as "Client"
participant API as "FastAPI /process<br/>engine/api.py"
participant Pipe as "process_image<br/>engine/pipeline.py"
participant Prep as "preprocess<br/>engine/preprocess.py"
participant Eng as "Engine.read<br/>engine/paddle_engine.py"
participant LS as "LineSet<br/>engine/lineset.py"
participant CLS as "classify<br/>engine/classify.py"
participant EXT as "read_fields<br/>engine/extract.py"
participant CONF as "assess<br/>engine/confidence.py"
participant SCH as "DocumentResult<br/>engine/schema.py"
Client->>API : POST /process (image, schemas_json)
API->>Pipe : process_image(bytes, schemas)
Pipe->>Prep : preprocess(bytes)
Prep-->>Pipe : BGR uint8 array
Pipe->>Eng : read(array)
Eng-->>LS : LineSet(rows, width, height, rotation)
Pipe->>CLS : classify(lineset, schemas)
CLS-->>Pipe : Classification(document_type, confidence, line_ids)
Pipe->>EXT : read_fields(lineset, document_type)
EXT-->>Pipe : Extraction(fields, evidence, uncertain_spacing)
Pipe->>CONF : assess(extraction, lineset, type, ids, from_model)
CONF-->>Pipe : Assessment(confidence, reasons, field_scores)
Pipe->>SCH : validate payload
SCH-->>API : DocumentResult
API-->>Client : JSON result
```

**Diagram sources**
- [api.py:59-90](file://engine/api.py#L59-L90)
- [pipeline.py:62-163](file://engine/pipeline.py#L62-L163)
- [preprocess.py:35-61](file://engine/preprocess.py#L35-L61)
- [paddle_engine.py:200-234](file://engine/paddle_engine.py#L200-L234)
- [lineset.py:132-179](file://engine/lineset.py#L132-L179)
- [classify.py:100-131](file://engine/classify.py#L100-L131)
- [extract.py:141-163](file://engine/extract.py#L141-L163)
- [confidence.py:38-104](file://engine/confidence.py#L38-L104)
- [schema.py:40-72](file://engine/schema.py#L40-L72)

## Detailed Component Analysis

### Six-Layer Processing Pipeline
The pipeline enforces a strict order and single-purpose steps. A failure is either an engine load or inference error, or an image decode error; low confidence is not a failure.

Key behaviors:
- Preprocess decodes, orients, resizes, and enhances contrast.
- Engine read returns a `LineSet`; timing is captured per engine call.
- Classification uses rules first, then custom keywords, then optional classifier fallback.
- Extraction records evidence and uncertainty flags.
- Assessment computes per-field scores and overall confidence, always capped at medium unless calibrated later.
- Result is validated against `DocumentResult` and enriched with engine metadata.

```mermaid
flowchart TD
Start(["Start process_image"]) --> Pre["Preprocess image bytes"]
Pre --> Read["Engine.read(image)"]
Read --> Build["build_result(lineset, schemas)"]
Build --> Classify["classify(lineset, schemas)"]
Classify --> Extract["read_fields(lineset, document_type)"]
Extract --> Assess["assess(extraction, lineset, type, ids, from_model)"]
Assess --> Validate["Validate against DocumentResult"]
Validate --> End(["Return payload"])
```

**Diagram sources**
- [pipeline.py:62-163](file://engine/pipeline.py#L62-L163)

**Section sources**
- [pipeline.py:1-164](file://engine/pipeline.py#L1-L164)

### PaddleOCR Integration and PP-OCRv5 Models
`PaddleEngine` configures:
- Detection and recognition model names defaulting to PP-OCRv5 mobile variants.
- Device selection from parameter or environment variable.
- Orientation classification enabled for both document and textline orientation.
- MKLDNN disabled by default due to known incompatibilities on some CPU builds; can be enabled where supported.
- Lazy loading to avoid paying model cost for health checks.
- Defensive parsing of PaddleOCR results across version shapes, raising a named contract error when keys change.

Environment variables:
- `ENGINE_DEVICE`: device string.
- `ENGINE_DET_MODEL`: detection model name.
- `ENGINE_REC_MODEL`: recognition model name.
- `ENGINE_MKLDNN`: enable oneDNN path.

**Section sources**
- [paddle_engine.py:28-31](file://engine/paddle_engine.py#L28-L31)
- [paddle_engine.py:115-196](file://engine/paddle_engine.py#L115-L196)
- [paddle_engine.py:200-234](file://engine/paddle_engine.py#L200-L234)
- [paddle_engine.py:240-292](file://engine/paddle_engine.py#L240-L292)

### Line Set Processing
`LineSet` preserves geometry and reading order:
- Groups boxes into visual rows using median line height and a bucket fraction.
- Orders within each row left-to-right.
- Provides `spaced` (human-readable) and `squashed` (A-Z0-9 only) views.
- Tracks per-line score and bounding box, and maps squashed indices back to line IDs.
- Computes aggregate signals like mean score, low-score share, and blank detection.

This structure enables geometry-aware extraction and accurate evidence reporting.

**Section sources**
- [lineset.py:1-200](file://engine/lineset.py#L1-L200)

### Rule-Based Classification Algorithms
Classification proceeds in this order:
1. Blank check returns `UNKNOWN`.
2. Word-anchored rules against spaced text.
3. Squashed rules against condensed all-caps transcripts.
4. Custom keywords from `document_schemas` for user-defined types.
5. Optional trained classifier fallback if artifacts exist and margins clear thresholds.

Built-in types include report and project categories. Custom types must provide keywords; otherwise they return `UNKNOWN` and require review. The trained classifier is marked as a model guess and forced into review.

**Section sources**
- [classify.py:30-131](file://engine/classify.py#L30-L131)
- [classify.py:134-222](file://engine/classify.py#L134-L222)

### Field Extraction Methods
Extraction combines:
- Date range parsing with support for dense day ranges.
- Series/fund normalization and canonical mapping.
- Unit detection from office stamps.
- Title derivation from canonical titles or project labels, including adjacent value lookup by geometry.
- Volume info assembly from file indicators, BND codes, check ranges, and stamp markers.
- Re-spacing of free-text values using a lexicon; uncertain spacing is flagged.

Evidence is recorded per field, including rule name and line IDs, enabling review and debugging.

**Section sources**
- [extract.py:32-163](file://engine/extract.py#L32-L163)
- [extract.py:169-337](file://engine/extract.py#L169-L337)
- [extract.py:343-449](file://engine/extract.py#L343-L449)

### Multi-Factor Confidence Scoring
Assessment considers:
- Blank covers.
- Unknown or model-derived document type.
- Missing required fields.
- Stamp completeness for volume marks.
- Spacing uncertainty for specific fields.
- Per-field worst line score, heuristic vs exact rule, and spacing certainty.

Overall confidence is capped at medium until calibrated on a blind set. Review reasons are deduplicated and translated into clerk-friendly facts.

**Section sources**
- [confidence.py:21-104](file://engine/confidence.py#L21-L104)
- [confidence.py:107-164](file://engine/confidence.py#L107-L164)

### Engine Protocol Abstraction and Fake Engine
The `Engine` protocol abstracts warm, read, and info. `PaddleEngine` implements production behavior; `FakeEngine` returns deterministic rows without requiring Paddle. The pipeline selects the engine via `get_engine()`, which honors `ENGINE_FAKE` and optionally `ENGINE_FAKE_ROWS` pointing to a JSON fixture.

This design allows full HTTP and UI flows to run on CPU-only machines and ensures tests exercise the same ordering and confidence logic as production.

**Section sources**
- [paddle_engine.py:67-113](file://engine/paddle_engine.py#L67-L113)
- [pipeline.py:30-60](file://engine/pipeline.py#L30-L60)

### Deterministic Rules Replace AI Models in the Read Path
After recognition, no AI model is invoked during the read path. Classification relies on rules and optional classifier fallback; extraction is fully deterministic; confidence is computed from evidence. The only ML component in the read path is PaddleOCR itself.

**Section sources**
- [pipeline.py:1-11](file://engine/pipeline.py#L1-L11)
- [classify.py:1-18](file://engine/classify.py#L1-L18)
- [extract.py:1-15](file://engine/extract.py#L1-L15)

### Configuration Options
Environment variables:
- `ENGINE_FAKE`: enable fake engine.
- `ENGINE_FAKE_ROWS`: path to JSON fixture for fake rows.
- `ENGINE_DEVICE`: target device for PaddleOCR.
- `ENGINE_DET_MODEL`: detection model name.
- `ENGINE_REC_MODEL`: recognition model name.
- `ENGINE_MKLDNN`: enable oneDNN.
- `ENGINE_MAX_DIMENSION`: maximum image dimension for preprocessing.
- `ENGINE_LEXICON_PATH`: override lexicon location.
- `ENGINE_DATASET_DIR`: dataset directory for training and lexicon rebuild.

HTTP endpoints:
- `/health`: service status, engine info, max dimension, dataset and models paths.
- `/warmup`: pre-load models and report latency.
- `/process`: accept image and optional schemas, return validated result.
- `/train`: train optional classifier and write artifacts.
- `/lexicon`: rebuild lexicon from corrections.

**Section sources**
- [paddle_engine.py:126-146](file://engine/paddle_engine.py#L126-L146)
- [preprocess.py:22-33](file://engine/preprocess.py#L22-L33)
- [normalize.py:24-27](file://engine/normalize.py#L24-L27)
- [api.py:28-126](file://engine/api.py#L28-L126)

### Performance Tuning Parameters
- `ENGINE_MAX_DIMENSION`: cap detection memory; evaluated ceiling is 1600 px; lowering below 1400 can reduce field accuracy.
- `ENGINE_MKLDNN`: enable oneDNN where supported to recover CPU speed lost by disabling it by default.
- `ENGINE_DEVICE`: select CPU or GPU backend supported by the installed Paddle build.
- Model selection via `ENGINE_DET_MODEL` and `ENGINE_REC_MODEL` to match hardware and accuracy targets.
- Warm endpoint to pay model load cost once instead of on the first request.

**Section sources**
- [preprocess.py:3-12](file://engine/preprocess.py#L3-L12)
- [preprocess.py:22-33](file://engine/preprocess.py#L22-L33)
- [paddle_engine.py:169-178](file://engine/paddle_engine.py#L169-L178)
- [api.py:43-56](file://engine/api.py#L43-L56)

### Debugging Techniques for OCR Accuracy Issues
- Inspect `rawCoverText`, `lines`, and `engine.pageRotation`, `width`, `height` to verify preprocessing and orientation.
- Use `fieldEvidence` and `reviewReasons` to trace which rules fired and why confidence was downgraded.
- Check `fieldScores` for per-field ratings and correlate with `mean_score` and `low_share` from the line set.
- Enable `ENGINE_FAKE=1` and supply `ENGINE_FAKE_ROWS` to reproduce issues deterministically without Paddle.
- Call `/warmup` to confirm model load success and measure startup latency.
- Rebuild the lexicon from corrections to improve re-spacing of project titles and other free-text values.
- Retrain the optional classifier when rule gaps appear for new layouts.

**Section sources**
- [pipeline.py:115-140](file://engine/pipeline.py#L115-L140)
- [confidence.py:133-164](file://engine/confidence.py#L133-L164)
- [api.py:28-56](file://engine/api.py#L28-L56)
- [dataset.py:97-137](file://engine/dataset.py#L97-L137)
- [train.py:22-76](file://engine/train.py#L22-L76)

## Dependency Analysis
The engine has a layered dependency graph. The HTTP layer depends on the pipeline; the pipeline depends on preprocess, engine, classify, extract, confidence, and schema. Extract depends on normalize and lexicon. Dataset and train depend on classify’s model directory and normalize’s lexicon loader.

```mermaid
graph LR
API["engine/api.py"] --> PIPE["engine/pipeline.py"]
PIPE --> PRE["engine/preprocess.py"]
PIPE --> ENG["engine/paddle_engine.py"]
PIPE --> LINES["engine/lineset.py"]
PIPE --> CLS["engine/classify.py"]
PIPE --> EXT["engine/extract.py"]
PIPE --> CONF["engine/confidence.py"]
PIPE --> SCH["engine/schema.py"]
EXT --> NORM["engine/normalize.py"]
NORM --> LEX["engine/lexicon.json"]
TRAIN["engine/train.py"] --> CLS
TRAIN --> DS["engine/dataset.py"]
DS --> NORM
```

**Diagram sources**
- [api.py:1-126](file://engine/api.py#L1-L126)
- [pipeline.py:1-164](file://engine/pipeline.py#L1-L164)
- [extract.py:1-449](file://engine/extract.py#L1-L449)
- [normalize.py:1-163](file://engine/normalize.py#L1-L163)
- [lexicon.json:1-146](file://engine/lexicon.json#L1-L146)
- [train.py:1-76](file://engine/train.py#L1-L76)
- [dataset.py:1-137](file://engine/dataset.py#L1-L137)

**Section sources**
- [api.py:1-126](file://engine/api.py#L1-L126)
- [pipeline.py:1-164](file://engine/pipeline.py#L1-L164)
- [train.py:1-76](file://engine/train.py#L1-L76)
- [dataset.py:1-137](file://engine/dataset.py#L1-L137)

## Performance Considerations
- Keep `ENGINE_MAX_DIMENSION` at or above 1400 px to preserve measured accuracy; 1600 px is the evaluated ceiling.
- Prefer `/warmup` to amortize model load time across requests.
- Enable `ENGINE_MKLDNN=1` only where the Paddle build supports oneDNN; otherwise leave it off to avoid inference failures.
- Choose appropriate `ENGINE_DET_MODEL` and `ENGINE_REC_MODEL` for the target hardware.
- Avoid unnecessary schema payloads; the API rejects oversized inputs.
- Use `FakeEngine` for fast CI and local iteration without heavy dependencies.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and remedies:
- PaddleOCR not installed or import fails: `/warmup` raises 503; install paddleocr or switch to `ENGINE_FAKE=1`.
- Inference shape mismatch: `EngineContractError` indicates a changed PaddleOCR result key; update the adapter paths.
- Blank or faded cover: treated as low confidence with `blank_cover`; inspect `rawCoverText` and `lines`.
- Unknown document type: add keywords to the schema or retrain the classifier; rule hits take precedence.
- Poor spacing recovery: rebuild the lexicon from corrections; uncertain spacing is flagged per field.
- Low field confidence: check `fieldEvidence`, `fieldScores`, and `reviewReasons`; verify line scores and heuristic usage.
- Orientation problems: confirm `pageRotation` and that orientation classification is enabled.

**Section sources**
- [paddle_engine.py:33-49](file://engine/paddle_engine.py#L33-L49)
- [paddle_engine.py:150-184](file://engine/paddle_engine.py#L150-L184)
- [confidence.py:49-104](file://engine/confidence.py#L49-L104)
- [api.py:43-90](file://engine/api.py#L43-L90)
- [dataset.py:97-137](file://engine/dataset.py#L97-L137)

## Conclusion
The OCR processing engine delivers a robust, deterministic extraction pipeline backed by PP-OCRv5 recognition. After recognition, classification, extraction, and confidence assessment rely on rules, geometry, and evidence rather than repeated AI calls. Configuration supports multiple models, performance tuning, and testing via a fake engine. Debugging is made explicit through evidence, review reasons, and schema-enforced responses. For ongoing improvement, corrections feed both the lexicon and the optional classifier, closing the feedback loop without compromising the read path’s determinism.

[No sources needed since this section summarizes without analyzing specific files]