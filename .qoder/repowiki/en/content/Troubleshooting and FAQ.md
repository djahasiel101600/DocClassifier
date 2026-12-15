# Troubleshooting and FAQ

<cite>
**Referenced Files in This Document**
- [README.md](file://README.md)
- [server.ts](file://server.ts)
- [engine/app.py](file://engine/app.py)
- [engine/api.py](file://engine/api.py)
- [engine/paddle_engine.py](file://engine/paddle_engine.py)
- [engine/pipeline.py](file://engine/pipeline.py)
- [engine/preprocess.py](file://engine/preprocess.py)
- [engine/lineset.py](file://engine/lineset.py)
- [engine/classify.py](file://engine/classify.py)
- [engine/extract.py](file://engine/extract.py)
- [engine/confidence.py](file://engine/confidence.py)
- [migrations/001-initial-schema.ts](file://migrations/001-initial-schema.ts)
- [migrations/002-ocr-document-schemas.ts](file://migrations/002-ocr-document-schemas.ts)
- [migrations/003-engine-runs.ts](file://migrations/003-engine-runs.ts)
- [migrations/004-field-corrections.ts](file://migrations/004-field-corrections.ts)
- [tests/integration/test-api-contract.test.js](file://tests/integration/test-api-contract.test.js)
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
9. [FAQ](#faq)
10. [Conclusion](#conclusion)

## Introduction
This document provides practical troubleshooting guidance, performance tuning advice, and an FAQ for operating the DocClassifier binder registry with its local PaddleOCR engine. It focuses on:
- OCR accuracy problems and how to interpret confidence and review reasons.
- Engine connectivity issues between the Node server and the Python FastAPI engine.
- Database schema migrations and SQLite recovery considerations.
- Memory management and latency control for large datasets and heavy image workloads.
- Diagnostic commands, log analysis techniques, and step-by-step resolution procedures.

The system uses a deterministic rule-based pipeline over PP-OCRv5 text detection and recognition. There is no language model in the read path; improvements come from clerk corrections that are folded into training artifacts and a re-spacing lexicon.

## Project Structure
At a high level:
- The Node application serves the UI, manages SQLite, proxies OCR requests, and exposes training endpoints.
- The Python FastAPI engine performs preprocessing, runs PaddleOCR, classifies documents, extracts fields, and computes confidence.
- Migrations define the database schema, including OCR schemas, engine run records, and field corrections.

```mermaid
graph TB
subgraph "Node Application"
A["Express Server<br/>server.ts"]
B["SQLite DB<br/>better-sqlite3"]
C["Dataset & Corrections<br/>dataset/, corrections.jsonl"]
end
subgraph "Python Engine"
D["FastAPI Router<br/>engine/api.py"]
E["PaddleOCR Adapter<br/>engine/paddle_engine.py"]
F["Pipeline Orchestrator<br/>engine/pipeline.py"]
G["Preprocessor<br/>engine/preprocess.py"]
H["Line Geometry<br/>engine/lineset.py"]
I["Classifier Rules<br/>engine/classify.py"]
J["Field Extractor<br/>engine/extract.py"]
K["Confidence Assessor<br/>engine/confidence.py"]
end
A --> |HTTP /api/engine/process| D
D --> F
F --> G
F --> E
E --> H
F --> I
F --> J
F --> K
A --> B
A --> C
```

**Diagram sources**
- [server.ts:510-800](file://server.ts#L510-L800)
- [engine/api.py:22-126](file://engine/api.py#L22-L126)
- [engine/pipeline.py:30-164](file://engine/pipeline.py#L30-L164)
- [engine/preprocess.py:22-61](file://engine/preprocess.py#L22-L61)
- [engine/lineset.py:31-200](file://engine/lineset.py#L31-L200)
- [engine/classify.py:30-222](file://engine/classify.py#L30-L222)
- [engine/extract.py:32-449](file://engine/extract.py#L32-L449)
- [engine/confidence.py:21-164](file://engine/confidence.py#L21-L164)

**Section sources**
- [README.md:1-230](file://README.md#L1-L230)
- [server.ts:1-800](file://server.ts#L1-L800)
- [engine/app.py:1-27](file://engine/app.py#L1-L27)

## Core Components
- Express server: configuration validation, warmup proxy, corpus inspection, schema management, cover storage, OCR processing proxy, and correction handling.
- FastAPI engine: health, warmup, process, train, and lexicon endpoints.
- Paddle adapter: lazy loading, orientation-aware inference, result-shape normalization, and error mapping.
- Pipeline: fixed sequence preprocess → read → classify → extract → assess → validate.
- Preprocessing: EXIF handling, dimension capping, contrast enhancement, and channel layout conversion.
- Line geometry: reading order, spaced/squashed views, score aggregation, and payload-safe serialization.
- Classification: built-in rules, custom keyword matching, optional linear fallback with margin gating.
- Extraction: label adjacency, regex extraction, fund normalization, volume stamp assembly, and spacing uncertainty tracking.
- Confidence: per-field scoring, required-field checks, stamp completeness, and capped overall rating.

**Section sources**
- [server.ts:16-72](file://server.ts#L16-L72)
- [server.ts:510-800](file://server.ts#L510-L800)
- [engine/api.py:22-126](file://engine/api.py#L22-L126)
- [engine/paddle_engine.py:115-292](file://engine/paddle_engine.py#L115-L292)
- [engine/pipeline.py:30-164](file://engine/pipeline.py#L30-L164)
- [engine/preprocess.py:22-61](file://engine/preprocess.py#L22-L61)
- [engine/lineset.py:31-200](file://engine/lineset.py#L31-L200)
- [engine/classify.py:30-222](file://engine/classify.py#L30-L222)
- [engine/extract.py:32-449](file://engine/extract.py#L32-L449)
- [engine/confidence.py:21-164](file://engine/confidence.py#L21-L164)

## Architecture Overview
The request flow starts at the scanner UI, goes through the Express server, and calls the engine’s `/process` endpoint. The engine preprocesses the image, runs PaddleOCR, builds a `LineSet`, classifies the document type, extracts fields, and computes confidence. Results include evidence line IDs so the UI can highlight recognized regions.

```mermaid
sequenceDiagram
participant UI as "Scanner UI"
participant API as "Express Server<br/>server.ts"
participant ENG as "FastAPI Engine<br/>engine/api.py"
participant PIPE as "Pipeline<br/>engine/pipeline.py"
participant PRE as "Preprocess<br/>engine/preprocess.py"
participant PAD as "PaddleEngine<br/>engine/paddle_engine.py"
participant LNS as "LineSet<br/>engine/lineset.py"
participant CLS as "Classify<br/>engine/classify.py"
participant EXT as "Extract<br/>engine/extract.py"
participant CONF as "Confidence<br/>engine/confidence.py"
UI->>API : POST /api/engine/process (imageBase64, mimeType)
API->>ENG : POST /process (multipart file + schemas_json)
ENG->>PIPE : process_image(image_bytes, schemas)
PIPE->>PRE : preprocess(image_bytes)
PRE-->>PIPE : numpy array
PIPE->>PAD : read(array)
PAD->>PAD : _load() if needed
PAD-->>PIPE : LineSet
PIPE->>CLS : classify(lineset, schemas)
CLS-->>PIPE : Classification
PIPE->>EXT : read_fields(lineset, document_type)
EXT-->>PIPE : Extraction
PIPE->>CONF : assess(extraction, lineset, ...)
CONF-->>PIPE : Assessment
PIPE-->>ENG : DocumentResult payload
ENG-->>API : JSON response
API-->>UI : Result with fields, evidence, engine info
```

**Diagram sources**
- [server.ts:764-800](file://server.ts#L764-L800)
- [engine/api.py:59-91](file://engine/api.py#L59-L91)
- [engine/pipeline.py:62-164](file://engine/pipeline.py#L62-L164)
- [engine/preprocess.py:35-61](file://engine/preprocess.py#L35-L61)
- [engine/paddle_engine.py:186-234](file://engine/paddle_engine.py#L186-L234)
- [engine/lineset.py:132-179](file://engine/lineset.py#L132-L179)
- [engine/classify.py:100-131](file://engine/classify.py#L100-L131)
- [engine/extract.py:141-163](file://engine/extract.py#L141-L163)
- [engine/confidence.py:38-104](file://engine/confidence.py#L38-L104)

## Detailed Component Analysis

### OCR Accuracy Problems
Common causes and diagnostics:
- Blank or faded covers return low confidence with `blank_cover`. This is expected behavior; send to review rather than retrying.
- De-spaced all-caps text arrives without spaces; squashed view powers classification and code-shaped rules. If spacing is uncertain, `spacing_uncertain:<field>` appears.
- Orientation matters: document and textline orientation are enabled. Vertical spine labels require orientation classification.
- Model contract changes can break parsing; the adapter raises a named contract error when keys change.

Diagnostics:
- Inspect `engine.lines` and `fieldEvidence` to see which lines produced each field.
- Check `confidence` and `reviewReasons`; treat `medium` as “read it, did not verify it” until calibration exists.
- Verify `ENGINE_MAX_DIMENSION` is at least 1400 px; below that, field accuracy silently drops.

Resolution steps:
- Ensure images are within supported formats and under size limits.
- Warm up the engine before scanning shifts to avoid cold-start penalties.
- If de-spaced covers underperform, switch to `server_*` models via `ENGINE_DET_MODEL` and `ENGINE_REC_MODEL`.
- Use the learning loop: correct fields, then refine classifier and rebuild lexicon.

**Section sources**
- [README.md:45-53](file://README.md#L45-L53)
- [README.md:187-197](file://README.md#L187-L197)
- [engine/preprocess.py:1-12](file://engine/preprocess.py#L1-L12)
- [engine/preprocess.py:22-32](file://engine/preprocess.py#L22-L32)
- [engine/paddle_engine.py:115-124](file://engine/paddle_engine.py#L115-L124)
- [engine/paddle_engine.py:248-269](file://engine/paddle_engine.py#L248-L269)
- [engine/lineset.py:8-17](file://engine/lineset.py#L8-L17)
- [engine/classify.py:1-18](file://engine/classify.py#L1-L18)
- [engine/extract.py:1-15](file://engine/extract.py#L1-L15)
- [engine/confidence.py:1-13](file://engine/confidence.py#L1-L13)

### Engine Connectivity Issues
Symptoms:
- 502 responses from `/api/engine/warmup` or `/api/engine/process`.
- Non-JSON warmup payloads.
- Timeouts during training or lexicon rebuild.

Diagnostics:
- Confirm `ENGINE_URL` points to the running FastAPI service.
- Call `/health` directly on the engine to inspect status, version, device, and dataset path.
- Validate timeout configuration; values must be integers between 1000 and 600000 ms.

Resolution steps:
- Start the engine first, then call `/api/engine/warmup` from the app.
- If the engine returns HTML or malformed JSON, inspect engine logs and ensure the router is included.
- For timeouts, increase `ENGINE_REQUEST_TIMEOUT_MS` within bounds and check CPU/memory pressure.

**Section sources**
- [server.ts:16-35](file://server.ts#L16-L35)
- [server.ts:513-550](file://server.ts#L513-L550)
- [server.ts:681-747](file://server.ts#L681-L747)
- [engine/app.py:1-27](file://engine/app.py#L1-L27)
- [engine/api.py:28-56](file://engine/api.py#L28-L56)

### Database Corruption Recovery
Key tables:
- `binders`, `categories`, `locations`, `circulation_logs`, `audits`, `audit_items`, `reserved_stickers`.
- `ocr_document_schemas` with active-version semantics.
- `engine_runs` storing full recognition results and metadata.
- `field_corrections` capturing human corrections for retraining.

Recovery guidance:
- The server enables WAL mode and foreign keys; use consistent backups of the data directory.
- Migrations are idempotent and applied at startup; do not manually edit migration history.
- If corruption occurs, restore from the latest backup and restart the server to reapply migrations.
- Keep `docclassifier-data` and Docker volumes safe; `docker compose down -v` destroys them.

Operational notes:
- Backups should include the SQLite file and the dataset directory containing transcripts and `corrections.jsonl`.
- Schema versions are stored per binder; mismatches cause validation errors during updates.

**Section sources**
- [server.ts:74-113](file://server.ts#L74-L113)
- [migrations/001-initial-schema.ts:1-101](file://migrations/001-initial-schema.ts#L1-L101)
- [migrations/002-ocr-document-schemas.ts:1-46](file://migrations/002-ocr-document-schemas.ts#L1-L46)
- [migrations/003-engine-runs.ts:1-39](file://migrations/003-engine-runs.ts#L1-L39)
- [migrations/004-field-corrections.ts:1-32](file://migrations/004-field-corrections.ts#L1-L32)
- [README.md:119-129](file://README.md#L119-L129)

### Memory Management for Large Datasets
Guidelines:
- Cap image dimensions with `ENGINE_MAX_DIMENSION`; default is 1600 px, minimum 640 px.
- Limit concurrency to one by default because the Paddle session is not thread-safe; widen only if necessary.
- Avoid oversized base64 payloads; the server enforces ~8 MB limits for processed images.
- The engine caps uploads at 12 MB and validates schema payload size.

Optimization tips:
- Warm up the engine once per shift to amortize model load.
- Prefer JPEG/PNG/WebP inputs and keep images sharp but not excessively large.
- Monitor `engine_ms` and page rotation in results to detect slow reads or orientation issues.

**Section sources**
- [server.ts:36-42](file://server.ts#L36-L42)
- [server.ts:764-800](file://server.ts#L764-L800)
- [engine/api.py:24-25](file://engine/api.py#L24-L25)
- [engine/api.py:68-84](file://engine/api.py#L68-L84)
- [engine/preprocess.py:22-32](file://engine/preprocess.py#L22-L32)
- [engine/paddle_engine.py:115-124](file://engine/paddle_engine.py#L115-L124)

## Dependency Analysis
The Node server depends on:
- SQLite via better-sqlite3 for persistence.
- Environment variables for engine URL, timeouts, dimensions, concurrency, and training token.
- Dataset directory for corpus counting and corrections file access.

The Python engine depends on:
- FastAPI for HTTP routing.
- PaddleOCR for detection and recognition.
- Local lexicon and optional classifier artifacts.

```mermaid
graph LR
NODE["Node Server<br/>server.ts"] --> SQLITE["SQLite<br/>better-sqlite3"]
NODE --> DATASET["Dataset & Corrections<br/>dataset/, corrections.jsonl"]
NODE --> ENGINE_API["FastAPI Engine<br/>engine/api.py"]
ENGINE_API --> PADDLE["PaddleOCR<br/>engine/paddle_engine.py"]
ENGINE_API --> PIPE["Pipeline<br/>engine/pipeline.py"]
PIPE --> PRE["Preprocess<br/>engine/preprocess.py"]
PIPE --> LINES["LineSet<br/>engine/lineset.py"]
PIPE --> CLASS["Classify<br/>engine/classify.py"]
PIPE --> EXTRACT["Extract<br/>engine/extract.py"]
PIPE --> CONF["Confidence<br/>engine/confidence.py"]
```

**Diagram sources**
- [server.ts:1-12](file://server.ts#L1-L12)
- [server.ts:74-113](file://server.ts#L74-L113)
- [engine/api.py:1-22](file://engine/api.py#L1-L22)
- [engine/pipeline.py:1-28](file://engine/pipeline.py#L1-L28)

**Section sources**
- [server.ts:1-12](file://server.ts#L1-L12)
- [engine/api.py:1-22](file://engine/api.py#L1-L22)

## Performance Considerations
- Warmup: call `/api/engine/warmup` before peak scanning to preload models.
- Concurrency: keep `ENGINE_CONCURRENCY` at 1 unless you have verified stability; the session is not thread-safe.
- Dimension cap: set `ENGINE_MAX_DIMENSION` near 1600 px for evaluated accuracy; lower values reduce memory but hurt accuracy.
- Timeout tuning: clamp `ENGINE_REQUEST_TIMEOUT_MS` between 1000 and 600000 ms; longer training may need higher values.
- Model selection: switch to `server_*` variants if mobile models underperform on de-spaced covers.
- Lexicon rebuild: fold corrected words into the vocabulary to improve spacing on recurring terms.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide

### Diagnosing OCR Accuracy
- Inspect `confidence` and `reviewReasons`. Look for `blank_cover`, `unknown_type`, `spacing_uncertain:<field>`, `low_confidence:<field>`, and `volume_stamp_incomplete:<mark>`.
- Review `fieldEvidence` to confirm which lines contributed to each field.
- Check `engine.pageRotation` and `engine.ms` for orientation and latency clues.

Steps:
- Verify image format and size.
- Ensure the engine is warmed up.
- If spacing is uncertain, rebuild the lexicon after corrections.
- If classification is wrong, refine the classifier using the learning loop.

**Section sources**
- [engine/confidence.py:38-104](file://engine/confidence.py#L38-L104)
- [engine/pipeline.py:115-164](file://engine/pipeline.py#L115-L164)
- [engine/extract.py:141-163](file://engine/extract.py#L141-L163)

### Resolving Engine Connectivity Failures
Checklist:
- Confirm `ENGINE_URL` matches the running FastAPI service.
- Call `/health` on the engine to verify status, version, device, and dataset path.
- Validate timeout configuration and network reachability.
- Ensure the FastAPI router is included and the environment is loaded before imports.

Actions:
- Restart the engine and call `/api/engine/warmup`.
- If non-JSON warmup responses appear, inspect engine logs and ensure proper routing.
- Increase timeout cautiously and monitor CPU/memory usage.

**Section sources**
- [server.ts:513-550](file://server.ts#L513-L550)
- [engine/app.py:1-27](file://engine/app.py#L1-L27)
- [engine/api.py:28-56](file://engine/api.py#L28-L56)

### Recovering from Database Issues
- Restore from the latest backup of `docclassifier-data` and dataset volumes.
- Restart the server to apply migrations automatically.
- Do not manually alter `schema_migrations`; let the startup logic manage it.
- Keep WAL mode enabled and avoid concurrent writes from multiple processes.

**Section sources**
- [server.ts:74-113](file://server.ts#L74-L113)
- [migrations/001-initial-schema.ts:1-101](file://migrations/001-initial-schema.ts#L1-L101)
- [migrations/002-ocr-document-schemas.ts:1-46](file://migrations/002-ocr-document-schemas.ts#L1-L46)
- [migrations/003-engine-runs.ts:1-39](file://migrations/003-engine-runs.ts#L1-L39)
- [migrations/004-field-corrections.ts:1-32](file://migrations/004-field-corrections.ts#L1-L32)

### Managing Memory and Latency
- Cap image dimensions with `ENGINE_MAX_DIMENSION`.
- Keep `ENGINE_CONCURRENCY` at 1 unless validated otherwise.
- Enforce input size limits; reject oversized base64 payloads early.
- Warm up the engine to avoid cold-start spikes.

**Section sources**
- [server.ts:36-42](file://server.ts#L36-L42)
- [server.ts:764-800](file://server.ts#L764-L800)
- [engine/api.py:24-25](file://engine/api.py#L24-L25)
- [engine/api.py:68-84](file://engine/api.py#L68-L84)
- [engine/preprocess.py:22-32](file://engine/preprocess.py#L22-L32)

### Log Analysis Techniques
- Use `/api/engine/config` to confirm configured device, models, concurrency, and timeout.
- Use `/api/engine/corpus` to verify dataset counts and pending corrections.
- Inspect `engine.ms` and `pageRotation` in results to detect slow reads or orientation anomalies.
- For training and lexicon operations, watch for timeout errors and non-JSON upstream responses.

**Section sources**
- [server.ts:513-550](file://server.ts#L513-L550)
- [server.ts:552-593](file://server.ts#L552-L593)
- [engine/pipeline.py:115-164](file://engine/pipeline.py#L115-L164)

## FAQ

#### What does a low-confidence result mean?
Low confidence indicates blank/faded text, missing required fields, uncertain spacing, or heuristic evidence. Treat these items for manual verification. Overall confidence is capped at medium until calibration exists.

**Section sources**
- [engine/confidence.py:1-13](file://engine/confidence.py#L1-L13)
- [engine/confidence.py:38-104](file://engine/confidence.py#L38-L104)

#### Why does my cover show spacing uncertainty?
De-spaced all-caps text often lacks word boundaries. The lexicon attempts to split known words; unknown splits remain verbatim and flagged. Rebuild the lexicon after correcting values to improve future reads.

**Section sources**
- [engine/lineset.py:8-17](file://engine/lineset.py#L8-L17)
- [engine/extract.py:1-15](file://engine/extract.py#L1-L15)
- [engine/extract.py:276-317](file://engine/extract.py#L276-L317)

#### How do I fix an unknown document type?
Custom types require detection keywords. Without a match, the result is UNKNOWN and routed to review. Add or adjust keywords in the schema, then refine the classifier if using the optional trained model.

**Section sources**
- [engine/classify.py:1-18](file://engine/classify.py#L1-L18)
- [engine/classify.py:100-131](file://engine/classify.py#L100-L131)

#### What should I do when the engine times out?
Increase `ENGINE_REQUEST_TIMEOUT_MS` within allowed bounds, ensure the engine is warmed up, and check CPU/memory pressure. For training and lexicon operations, allow extra time and verify the dataset path.

**Section sources**
- [server.ts:16-35](file://server.ts#L16-L35)
- [server.ts:681-747](file://server.ts#L681-L747)

#### How do I back up and recover the database?
Back up the `docclassifier-data` volume and the dataset directory. Restore the files and restart the server; migrations will apply automatically. Do not destroy volumes with `docker compose down -v` without backing up first.

**Section sources**
- [README.md:119-129](file://README.md#L119-L129)
- [server.ts:74-113](file://server.ts#L74-L113)

#### How can I improve OCR speed?
Warm up the engine, keep concurrency at 1, cap image dimensions, and use supported formats. If mobile models are too slow, consider switching to server variants where appropriate.

**Section sources**
- [README.md:227-230](file://README.md#L227-L230)
- [engine/paddle_engine.py:115-124](file://engine/paddle_engine.py#L115-L124)
- [engine/preprocess.py:22-32](file://engine/preprocess.py#L22-L32)

#### Where do clerk corrections go?
Corrections update the binder, insert rows into `field_corrections`, and append to `dataset/corrections.jsonl`. After refining the classifier and rebuilding the lexicon, pending corrections are exported and marked.

**Section sources**
- [README.md:139-160](file://README.md#L139-L160)
- [migrations/004-field-corrections.ts:1-32](file://migrations/004-field-corrections.ts#L1-L32)
- [server.ts:1597-1626](file://server.ts#L1597-L1626)

## Conclusion
Effective operation hinges on clear diagnostics, disciplined configuration, and the learning loop. Interpret confidence and review reasons carefully, keep the engine warmed up, tune dimensions and timeouts conservatively, and maintain robust backups. When accuracy lags, correct fields, refine the classifier, and rebuild the lexicon to fold real-world corrections into deterministic improvements.

[No sources needed since this section summarizes without analyzing specific files]