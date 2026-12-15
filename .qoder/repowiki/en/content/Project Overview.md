# Project Overview

<cite>
**Referenced Files in This Document**
- [README.md](file://README.md)
- [package.json](file://package.json)
- [server.ts](file://server.ts)
- [compose.yaml](file://compose.yaml)
- [Dockerfile.engine](file://Dockerfile.engine)
- [engine/app.py](file://engine/app.py)
- [engine/pipeline.py](file://engine/pipeline.py)
- [engine/classify.py](file://engine/classify.py)
- [engine/extract.py](file://engine/extract.py)
- [engine/confidence.py](file://engine/confidence.py)
- [engine/paddle_engine.py](file://engine/paddle_engine.py)
- [src/App.tsx](file://src/App.tsx)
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
DocClassifier is a local full-stack binder registry system with native cover reading. Records-room staff scan a binder cover; the engine reads printed text, deterministic rules turn that text into filing fields, and anything the engine cannot prove lands in a review queue with the recognized boxes shown to the clerk.

Key characteristics:
- Deterministic rule-based document classification over both spaced and squashed OCR output.
- PaddleOCR 3.x integration for detection, recognition, document orientation, and textline orientation.
- Geometry-aware field extraction using label adjacency and line bounding boxes.
- A learning loop where clerk corrections become training data for classifier refinement and lexicon rebuilding.
- No language model in the read path. Recognition comes from PaddleOCR; extraction is rules plus geometry. The only way naming improves is through clerk corrections folded back into the classifier and re-spacing lexicon.

Target audience:
- Records-room staff who scan covers, verify results, correct uncertain fields, and manage binders.
- Developers who extend schemas, tune rules, or operate the OCR training endpoints.

System requirements:
- Node.js 20+ for the application server and frontend build.
- Python 3.11+ for the extraction engine.
- CPU-only PaddleOCR deployment; model weights are baked into the engine image at build time.

## Project Structure
The repository separates the React frontend, Express backend, migrations, dataset corpus, and the Python OCR engine:

```mermaid
graph TB
subgraph "Frontend"
App["src/App.tsx"]
Components["src/components/*"]
end
subgraph "Application Server"
Server["server.ts"]
Migrations["migrations/*.ts"]
Package["package.json"]
end
subgraph "Python Engine"
FastAPI["engine/app.py"]
Pipeline["engine/pipeline.py"]
Classify["engine/classify.py"]
Extract["engine/extract.py"]
Confidence["engine/confidence.py"]
Paddle["engine/paddle_engine.py"]
end
subgraph "Deployment"
Compose["compose.yaml"]
EngineImage["Dockerfile.engine"]
end
App --> Server
Server --> FastAPI
FastAPI --> Pipeline
Pipeline --> Classify
Pipeline --> Extract
Pipeline --> Confidence
Pipeline --> Paddle
Compose --> Server
Compose --> FastAPI
EngineImage --> FastAPI
```

**Diagram sources**
- [src/App.tsx:1-328](file://src/App.tsx#L1-L328)
- [server.ts:1-800](file://server.ts#L1-L800)
- [engine/app.py:1-27](file://engine/app.py#L1-L27)
- [engine/pipeline.py:1-164](file://engine/pipeline.py#L1-L164)
- [engine/classify.py:1-222](file://engine/classify.py#L1-L222)
- [engine/extract.py:1-449](file://engine/extract.py#L1-L449)
- [engine/confidence.py:1-164](file://engine/confidence.py#L1-L164)
- [engine/paddle_engine.py:1-292](file://engine/paddle_engine.py#L1-L292)
- [compose.yaml:1-108](file://compose.yaml#L1-L108)
- [Dockerfile.engine:1-64](file://Dockerfile.engine#L1-L64)

**Section sources**
- [README.md:1-230](file://README.md#L1-L230)
- [package.json:1-44](file://package.json#L1-L44)
- [compose.yaml:1-108](file://compose.yaml#L1-L108)

## Core Components
- React frontend: routes views such as binder registry, batch scanner, QR desk scanner, categories, locations, circulation, audits, labels, reports, and the Engine & Learning page.
- Express backend: manages SQLite database, OCR schema definitions, cover storage, binder lifecycle, and proxy calls to the Python engine. It also exposes training and lexicon endpoints guarded by a token.
- Python engine: FastAPI service wrapping PaddleOCR and running the six-layer pipeline: preprocess, OCR, lineset construction, classification, extraction, and confidence assessment.
- Dataset and learning loop: sidecar transcripts per document type, a corrections file written by the app and read by the engine, and endpoints to refine the classifier and rebuild the re-spacing lexicon.

**Section sources**
- [src/App.tsx:1-328](file://src/App.tsx#L1-L328)
- [server.ts:1-800](file://server.ts#L1-L800)
- [engine/app.py:1-27](file://engine/app.py#L1-L27)
- [engine/pipeline.py:1-164](file://engine/pipeline.py#L1-L164)
- [README.md:139-186](file://README.md#L139-L186)

## Architecture Overview
The system combines a React UI, an Express API, and a Python OCR engine. The UI scans or selects images, the Express server validates inputs and proxies requests to the engine, and the engine returns structured fields, evidence, and confidence.

```mermaid
sequenceDiagram
participant User as "Records Clerk"
participant Frontend as "React App"
participant Backend as "Express Server"
participant Engine as "FastAPI Engine"
participant OCR as "PaddleOCR"
participant Rules as "Rules + Geometry"
participant DB as "SQLite"
User->>Frontend : "Scan cover or select image"
Frontend->>Backend : "POST /api/engine/process"
Backend->>Backend : "Validate image and size"
Backend->>Engine : "POST /api/engine/process"
Engine->>OCR : "Preprocess and predict lines"
OCR-->>Engine : "Lines with text, score, box"
Engine->>Rules : "Classify and extract fields"
Rules-->>Engine : "Fields, evidence, reasons"
Engine-->>Backend : "DocumentResult payload"
Backend->>DB : "Persist binder and metadata"
Backend-->>Frontend : "Result and next steps"
Frontend-->>User : "Show fields, evidence, and review queue"
```

**Diagram sources**
- [server.ts:764-800](file://server.ts#L764-L800)
- [engine/pipeline.py:62-164](file://engine/pipeline.py#L62-L164)
- [engine/paddle_engine.py:200-234](file://engine/paddle_engine.py#L200-L234)
- [engine/classify.py:100-131](file://engine/classify.py#L100-L131)
- [engine/extract.py:141-163](file://engine/extract.py#L141-L163)
- [engine/confidence.py:38-104](file://engine/confidence.py#L38-L104)

## Detailed Component Analysis

### Six-layer processing pipeline
The pipeline is fixed and each step has one job:
1. Preprocess: decode image, handle EXIF, cap dimension, deskew.
2. OCR: PaddleOCR predicts lines with text, score, box, and rotation.
3. Lineset: builds reading order, spaced and squashed views, and line IDs.
4. Classification: applies squashed rules, custom keywords, and optional linear fallback.
5. Extraction: uses label adjacency and regex over both views to produce fields and evidence.
6. Confidence: scores lines, rule strength, and spacing certainty to produce overall rating and review reasons.

```mermaid
flowchart TD
Start(["Image bytes"]) --> Pre["Preprocess<br/>decode / EXIF / cap / deskew"]
Pre --> OCR["PaddleOCR predict<br/>LineSet(text, score, box, rotation)"]
OCR --> Lineset["Lineset<br/>reading order, spaced + squashed, line ids"]
Lineset --> Classify["Classify<br/>squashed rules → keywords → optional linear fallback"]
Classify --> Extract["Extract<br/>label adjacency + regex → fields + evidence"]
Extract --> Confidence["Confidence<br/>line scores + rule strength + spacing certainty"]
Confidence --> Result(["DocumentResult<br/>fields, reviewReasons, fieldEvidence, lines, engine info"])
```

**Diagram sources**
- [engine/pipeline.py:1-164](file://engine/pipeline.py#L1-L164)
- [engine/preprocess.py](file://engine/preprocess.py)
- [engine/paddle_engine.py:1-292](file://engine/paddle_engine.py#L1-L292)
- [engine/lineset.py](file://engine/lineset.py)
- [engine/classify.py:1-222](file://engine/classify.py#L1-L222)
- [engine/extract.py:1-449](file://engine/extract.py#L1-L449)
- [engine/confidence.py:1-164](file://engine/confidence.py#L1-L164)

**Section sources**
- [README.md:15-53](file://README.md#L15-L53)
- [engine/pipeline.py:1-164](file://engine/pipeline.py#L1-L164)

### Deterministic classification
Classification runs two passes over every cover:
- Word-anchored rules against the readable view.
- The same rules against the squashed view for condensed capitals returned without gaps.
Custom document types are matched by configured detection keywords. There is no model prompt fallback; a custom type with no keyword hit returns UNKNOWN and goes to review. An optional trained classifier may answer when it clears its own decision boundary by a measured margin, and the result is marked as a model guess so the review step is forced.

```mermaid
flowchart TD
Input["Recognized text"] --> Spaced["Spaced view rules"]
Spaced --> Matched{"Rule matched?"}
Matched --> |Yes| RuleHit["Return document type with high confidence"]
Matched --> |No| Squashed["Squashed view rules"]
Squashed --> Custom["Custom keyword matches"]
Custom --> Single{"Exactly one match?"}
Single --> |Yes| CustomHit["Return custom document type"]
Single --> |No| Fallback["Optional linear fallback"]
Fallback --> Gate{"Clears decision boundary and margin?"}
Gate --> |Yes| ModelGuess["Return model guess with margin"]
Gate --> |No| Unknown["Return UNKNOWN"]
```

**Diagram sources**
- [engine/classify.py:1-222](file://engine/classify.py#L1-L222)

**Section sources**
- [engine/classify.py:1-222](file://engine/classify.py#L1-L222)

### Geometry-aware field extraction
Extraction uses label adjacency and line geometry:
- Labels can be matched against the squashed view and their value taken from the same line after the colon or from the next line.
- Free-text values come back as one capital run and are re-spaced through the lexicon; if segmentation fails, the raw value is returned with an uncertainty flag.
- Evidence records which lines produced each field, enabling traceability and on-cover highlighting.

```mermaid
flowchart TD
Lines["LineSet with boxes and IDs"] --> LabelAdj["Label adjacency search"]
LabelAdj --> ColonValue{"Colon present?"}
ColonValue --> |Yes| Tail["Clean tail after colon"]
ColonValue --> |No| NextLines["Check following lines"]
NextLines --> Value["Extract candidate value"]
Tail --> Respace["Re-space via lexicon"]
Value --> Respace
Respace --> Certain{"Segmentation certain?"}
Certain --> |Yes| Field["Field value recorded"]
Certain --> |No| Uncertain["Mark spacing_uncertain:<field>"]
Field --> Evidence["Record lineIds and rule"]
Uncertain --> Evidence
```

**Diagram sources**
- [engine/extract.py:1-449](file://engine/extract.py#L1-L449)

**Section sources**
- [engine/extract.py:1-449](file://engine/extract.py#L1-L449)

### Confidence and review
Confidence is assessed against three pieces of evidence:
- Recognizer score on the source line.
- Whether the producing rule is exact or heuristic.
- Whether free-text re-spacing was able to segment the value.

Overall confidence is capped at medium until blind-set calibration exists. Review reasons include blank cover, unknown type, missing required fields, spacing uncertainty, low-confidence fields, and incomplete volume stamps.

```mermaid
flowchart TD
Extraction["Extraction with fields and evidence"] --> Blank{"Blank cover?"}
Blank --> |Yes| LowBlank["Low confidence, reason: blank_cover"]
Blank --> |No| TypeCheck{"Unknown type or model guess?"}
TypeCheck --> |Yes| AddReason["Add reason: unknown_type or low_confidence:documentType"]
TypeCheck --> |No| Required["Check required fields"]
Required --> Spacing["Check spacing uncertainty"]
Spacing --> Scores["Score each field by line score, heuristic, uncertainty"]
Scores --> Overall["Compute overall confidence (capped at medium)"]
Overall --> Reasons["Produce deduplicated review reasons"]
```

**Diagram sources**
- [engine/confidence.py:1-164](file://engine/confidence.py#L1-L164)

**Section sources**
- [engine/confidence.py:1-164](file://engine/confidence.py#L1-L164)

### Learning loop
Every correction becomes training data on the same request that updates the binder:
- Correction endpoint updates binder columns, inserts a row into field_corrections, and appends to dataset/corrections.jsonl.
- Engine & Learning page shows corpus size and how many corrections are not yet folded in.
- Refine classifier retrains the document-type classifier over the folder corpus plus corrections.
- Rebuild lexicon adds words from corrected values to the re-spacing vocabulary.

```mermaid
sequenceDiagram
participant Clerk as "Clerk"
participant UI as "Engine & Learning Page"
participant Backend as "Express Server"
participant Engine as "FastAPI Engine"
participant Corpus as "Dataset + corrections.jsonl"
Clerk->>UI : "Correct a field"
UI->>Backend : "PATCH /api/binders/ : id/correction"
Backend->>Corpus : "Append correction"
Backend-->>UI : "Updated binder"
Clerk->>UI : "Refine classifier"
UI->>Backend : "POST /api/engine/train"
Backend->>Engine : "POST /train(datasetPath)"
Engine->>Corpus : "Read corpus and corrections"
Engine-->>Backend : "Training result"
Backend-->>UI : "Corpus updated"
Clerk->>UI : "Rebuild lexicon"
UI->>Backend : "POST /api/engine/lexicon"
Backend->>Engine : "POST /lexicon(datasetPath)"
Engine->>Corpus : "Update lexicon"
Engine-->>Backend : "Lexicon rebuilt"
```

**Diagram sources**
- [README.md:139-160](file://README.md#L139-L160)
- [server.ts:681-747](file://server.ts#L681-L747)

**Section sources**
- [README.md:139-160](file://README.md#L139-L160)
- [server.ts:681-747](file://server.ts#L681-L747)

### Target audience and usage
- Records-room staff use the Batch Scanner and QR Desk Scanner to capture covers, verify extracted fields, correct uncertain values, and print QR labels.
- Developers configure OCR models, define custom document schemas, and operate training and lexicon endpoints behind a token.

**Section sources**
- [src/App.tsx:1-328](file://src/App.tsx#L1-L328)
- [server.ts:437-451](file://server.ts#L437-L451)
- [README.md:54-82](file://README.md#L54-L82)

## Dependency Analysis
The application depends on:
- React and Vite for the frontend.
- Express and better-sqlite3 for the backend.
- FastAPI and PaddleOCR for the engine.
- Docker Compose for orchestrating services and volumes.

```mermaid
graph LR
React["React + Vite"] --> Express["Express + SQLite"]
Express --> FastAPI["FastAPI"]
FastAPI --> Paddle["PaddleOCR"]
Compose["Docker Compose"] --> Express
Compose --> FastAPI
```

**Diagram sources**
- [package.json:1-44](file://package.json#L1-L44)
- [server.ts:1-800](file://server.ts#L1-L800)
- [engine/app.py:1-27](file://engine/app.py#L1-L27)
- [compose.yaml:1-108](file://compose.yaml#L1-L108)

**Section sources**
- [package.json:1-44](file://package.json#L1-L44)
- [compose.yaml:1-108](file://compose.yaml#L1-L108)

## Performance Considerations
- Paddle sessions are not thread-safe; concurrency defaults to one cover at a time unless explicitly widened.
- Request timeouts are bounded between 10 seconds and 600 seconds.
- Model weights are baked into the engine image at build time to avoid first-run downloads on isolated machines.
- Warmup endpoint preloads models before the first cover of a shift.
- Confidence is capped at medium until blind-set calibration exists, preventing overstated accuracy.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- Engine unavailable: check ENGINE_URL, container health, and whether Paddle import succeeded.
- Non-JSON warmup or training response: inspect engine logs and ensure the engine process is reachable.
- Unsupported image format or oversized image: accept JPEG, PNG, or WebP under the configured limit.
- Training disabled: configure OCR_TRAINING_TOKEN to enable schema, train, and lexicon writes.
- Blank or faded cover: expected behavior returns low confidence with blank_cover; send to review queue instead of retrying.

**Section sources**
- [server.ts:515-550](file://server.ts#L515-L550)
- [server.ts:764-800](file://server.ts#L764-L800)
- [engine/paddle_engine.py:150-184](file://engine/paddle_engine.py#L150-L184)
- [README.md:187-197](file://README.md#L187-L197)

## Conclusion
DocClassifier delivers a deterministic, traceable binder registry workflow. It avoids language models in the read path, relying on PaddleOCR for recognition and deterministic rules plus geometry for classification and extraction. Clerk corrections feed a learning loop that refines the classifier and re-spacing lexicon. The architecture cleanly separates the React frontend, Express backend, and Python OCR engine, with Docker Compose providing a reproducible deployment for offline records rooms.

[No sources needed since this section summarizes without analyzing specific files]