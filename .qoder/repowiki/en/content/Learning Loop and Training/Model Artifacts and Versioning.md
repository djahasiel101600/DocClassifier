# Model Artifacts and Versioning

<cite>
**Referenced Files in This Document**
- [README.md](file://README.md)
- [engine/app.py](file://engine/app.py)
- [engine/api.py](file://engine/api.py)
- [engine/classify.py](file://engine/classify.py)
- [engine/train.py](file://engine/train.py)
- [engine/dataset.py](file://engine/dataset.py)
- [engine/pipeline.py](file://engine/pipeline.py)
- [engine/paddle_engine.py](file://engine/paddle_engine.py)
- [engine/tests/conftest.py](file://engine/tests/conftest.py)
- [engine/tests/fixtures/fake-cover-rows.json](file://engine/tests/fixtures/fake-cover-rows.json)
- [server.ts](file://server.ts)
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
This document explains how trained model artifacts are produced, stored, validated, and consumed by the runtime classification path. It covers the `MODEL_DIR` layout, the pickle-based serialization format for the classifier and vectorizer, artifact lifecycle management, and the relationship between PaddleOCR, the optional trained classifier, and deterministic rules. It also documents testing fixtures, validation procedures, rollback strategies, deployment guidance, backup procedures, compatibility checks, performance monitoring, degradation detection, and retraining triggers.

## Project Structure
The engine is a FastAPI service that exposes health, warmup, processing, training, and lexicon endpoints. Trained artifacts live under `engine/models/`, while PaddleOCR weights are cached separately at build time or on first run. The Node server proxies training requests and manages schemas and corrections.

```mermaid
graph TB
subgraph "Engine Service"
APP["FastAPI app<br/>engine/app.py"]
API["HTTP routes<br/>engine/api.py"]
PIPE["Pipeline orchestration<br/>engine/pipeline.py"]
CLASSIFY["Rules + optional model<br/>engine/classify.py"]
TRAIN["Classifier trainer<br/>engine/train.py"]
DATASET["Corpus assembly<br/>engine/dataset.py"]
PADDLE["Paddle adapter<br/>engine/paddle_engine.py"]
end
subgraph "Artifacts"
MODELS["engine/models/<br/>classifier.pkl<br/>vectorizer.pkl"]
LEXICON["engine/lexicon.json"]
CORRECTIONS["dataset/corrections.jsonl"]
end
subgraph "Node Server"
SERVER["Express proxy<br/>server.ts"]
end
APP --> API
API --> PIPE
PIPE --> CLASSIFY
PIPE --> PADDLE
API --> TRAIN
TRAIN --> DATASET
TRAIN --> MODELS
CLASSIFY --> MODELS
DATASET --> CORRECTIONS
SERVER --> API
```

**Diagram sources**
- [engine/app.py:1-27](file://engine/app.py#L1-L27)
- [engine/api.py:28-125](file://engine/api.py#L28-L125)
- [engine/pipeline.py:62-164](file://engine/pipeline.py#L62-L164)
- [engine/classify.py:39-41](file://engine/classify.py#L39-L41)
- [engine/train.py:22-76](file://engine/train.py#L22-L76)
- [engine/dataset.py:73-94](file://engine/dataset.py#L73-L94)
- [engine/paddle_engine.py:115-234](file://engine/paddle_engine.py#L115-L234)
- [server.ts:681-709](file://server.ts#L681-L709)

**Section sources**
- [engine/app.py:1-27](file://engine/app.py#L1-L27)
- [engine/api.py:28-125](file://engine/api.py#L28-L125)
- [engine/pipeline.py:62-164](file://engine/pipeline.py#L62-L164)
- [engine/classify.py:39-41](file://engine/classify.py#L39-L41)
- [engine/train.py:22-76](file://engine/train.py#L22-L76)
- [engine/dataset.py:73-94](file://engine/dataset.py#L73-L94)
- [engine/paddle_engine.py:115-234](file://engine/paddle_engine.py#L115-L234)
- [server.ts:681-709](file://server.ts#L681-L709)

## Core Components
- `MODEL_DIR` and artifact paths:
  - `MODEL_DIR` is defined relative to `engine/classify.py`.
  - Two files are used at runtime: `classifier.pkl` and `vectorizer.pkl`.
- Training pipeline:
  - Assembles corpus from dataset folders and `corrections.jsonl`.
  - Fits a TF-IDF vectorizer and a linear SVM classifier.
  - Writes both artifacts atomically into `engine/models/`.
- Runtime classification:
  - Deterministic rules run first.
  - If no rule matches, the optional trained classifier is loaded and gated by decision score and margin thresholds.
  - A stale or unreadable artifact is ignored; the scan continues without the model.

**Section sources**
- [engine/classify.py:39-41](file://engine/classify.py#L39-L41)
- [engine/classify.py:158-200](file://engine/classify.py#L158-L200)
- [engine/train.py:22-76](file://engine/train.py#L22-L76)
- [engine/dataset.py:73-94](file://engine/dataset.py#L73-L94)

## Architecture Overview
The runtime path is fixed and defensive: preprocessing, OCR, classification, extraction, confidence assessment, and schema validation. The optional trained classifier is a fallback after rules fail.

```mermaid
sequenceDiagram
participant Client as "Client"
participant API as "engine/api.py"
participant Pipeline as "engine/pipeline.py"
participant Rules as "engine/classify.py"
participant Model as "engine/models/*.pkl"
participant OCR as "engine/paddle_engine.py"
Client->>API : POST /process
API->>Pipeline : process_image(image_bytes, schemas)
Pipeline->>OCR : read(image)
OCR-->>Pipeline : LineSet
Pipeline->>Rules : classify(lineset, schemas)
Rules->>Rules : rules match (spaced/squashed)
alt No rule match
Rules->>Model : load classifier + vectorizer
Model-->>Rules : scores if present
Rules-->>Pipeline : Classification (may be UNKNOWN)
else Rule matched
Rules-->>Pipeline : Classification with evidence
end
Pipeline-->>API : DocumentResult payload
API-->>Client : JSON response
```

**Diagram sources**
- [engine/api.py:59-90](file://engine/api.py#L59-L90)
- [engine/pipeline.py:62-164](file://engine/pipeline.py#L62-L164)
- [engine/classify.py:100-131](file://engine/classify.py#L100-L131)
- [engine/classify.py:158-200](file://engine/classify.py#L158-L200)
- [engine/paddle_engine.py:200-234](file://engine/paddle_engine.py#L200-L234)

## Detailed Component Analysis

### MODEL_DIR Structure and Serialization Format
- Directory:
  - `engine/models/` is created by the trainer if missing.
- Files:
  - `classifier.pkl`: serialized scikit-learn `LinearSVC`.
  - `vectorizer.pkl`: serialized scikit-learn `TfidfVectorizer`.
- Format:
  - Python `pickle` binary dumps.
  - Loaded lazily during classification only when both files exist.
- Safety:
  - Load failures return `None` and do not break scanning.
  - Tests point artifact paths to a non-existent directory to avoid order-dependent behavior.

```mermaid
flowchart TD
Start(["Train entry"]) --> CheckDataset["Validate dataset_dir exists"]
CheckDataset --> BuildCorpus["Assemble texts + labels"]
BuildCorpus --> FitVectorizer["Fit TfidfVectorizer"]
FitVectorizer --> Split["Train/test split"]
Split --> FitModel["Fit LinearSVC"]
FitModel --> Report["Compute accuracy + macro F1"]
Report --> Refit["Refit on full features"]
Refit --> WriteModel["Write classifier.pkl"]
WriteModel --> WriteVectorizer["Write vectorizer.pkl"]
WriteVectorizer --> ReturnReport["Return metrics + artifact paths"]
```

**Diagram sources**
- [engine/train.py:22-76](file://engine/train.py#L22-L76)

**Section sources**
- [engine/classify.py:39-41](file://engine/classify.py#L39-L41)
- [engine/classify.py:158-200](file://engine/classify.py#L158-L200)
- [engine/train.py:22-76](file://engine/train.py#L22-L76)
- [engine/tests/conftest.py:18-24](file://engine/tests/conftest.py#L18-L24)

### Artifact Lifecycle Management
- Creation:
  - Triggered by `POST /train` on the engine API.
  - The Node server calls `/api/engine/train` with the configured dataset path.
- Validation:
  - Trainer requires at least two document-type folders with transcripts.
  - Corpus must have enough samples per class for stratified split when possible.
  - Validation metrics include accuracy and macro F1.
- Consumption:
  - Runtime loads both files together; absence disables the model fallback.
  - Any exception during load is caught and treated as “no model”.
- Rollback:
  - Because the model is optional and gated, a bad artifact degrades gracefully to rules-only.
  - To fully roll back, remove or replace the artifacts so the gate skips them.

```mermaid
stateDiagram-v2
[*] --> Untrained
Untrained --> Validating : "POST /train"
Validating --> Trained : "Metrics recorded, artifacts written"
Validating --> Untrained : "Validation error"
Trained --> Inference : "Runtime classify()"
Inference --> Trained : "Gate passes"
Inference --> RulesOnly : "Gate fails or load error"
RulesOnly --> Trained : "Re-train or restore artifacts"
```

**Diagram sources**
- [engine/api.py:93-101](file://engine/api.py#L93-L101)
- [engine/train.py:22-76](file://engine/train.py#L22-L76)
- [engine/classify.py:158-200](file://engine/classify.py#L158-L200)

**Section sources**
- [engine/api.py:93-101](file://engine/api.py#L93-L101)
- [engine/train.py:22-76](file://engine/train.py#L22-L76)
- [engine/classify.py:158-200](file://engine/classify.py#L158-L200)

### Relationship Between Trained Models, Vectorizers, and Runtime Classification
- Vectorizer:
  - Character n-gram TF-IDF with range `(3, 5)` and minimum document frequency 2.
  - Must match the exact configuration used at train time.
- Classifier:
  - LinearSVC fit on the same vectorized space.
  - Decision function output is gated by a minimum decision score and minimum margin.
- Runtime flow:
  - Rules are evaluated first on spaced and squashed text views.
  - Custom keywords can match before the model.
  - Only if no rule or custom keyword matches does the model attempt classification.
  - Confidence returned by the model is logistic of the margin and is not calibrated.

```mermaid
flowchart TD
Input["Cover text"] --> Rules["Deterministic rules"]
Rules --> |Match| RuleVerdict["Rule verdict + evidence"]
Rules --> |No match| Custom["Custom keyword matching"]
Custom --> |Single match| CustomVerdict["Custom verdict"]
Custom --> |Ambiguous or none| Model["Load classifier + vectorizer"]
Model --> |Present & valid| Gate{"Decision score ≥ min AND margin ≥ threshold?"}
Gate --> |Yes| ModelVerdict["Model verdict + uncalibrated confidence"]
Gate --> |No| Unknown["UNKNOWN"]
Model --> |Absent or invalid| Unknown
```

**Diagram sources**
- [engine/classify.py:100-131](file://engine/classify.py#L100-L131)
- [engine/classify.py:158-200](file://engine/classify.py#L158-L200)

**Section sources**
- [engine/classify.py:100-131](file://engine/classify.py#L100-L131)
- [engine/classify.py:158-200](file://engine/classify.py#L158-L200)
- [engine/train.py:42-56](file://engine/train.py#L42-L56)

### Fake Cover Rows Fixture Usage for Testing
- Purpose:
  - Provide deterministic line sets without running PaddleOCR.
- Configuration:
  - Set `ENGINE_FAKE=1` and `ENGINE_ENGINE_ROWS` pointing to a JSON fixture.
  - The pipeline reads the fixture and constructs rows with synthetic boxes.
- Fixture content:
  - Array of `{text, score}` entries.
  - Used to exercise ordering, confidence, and review logic deterministically.

```mermaid
flowchart TD
Env["ENGINE_FAKE=1<br/>ENGINE_FAKE_ROWS=path"] --> Pipeline["pipeline.get_engine()"]
Pipeline --> Fake["FakeEngine(rows)"]
Fake --> Read["read(image) -> LineSet.from_rows"]
Read --> Classify["classify(lineset)"]
Classify --> Result["DocumentResult"]
```

**Diagram sources**
- [engine/pipeline.py:30-60](file://engine/pipeline.py#L30-L60)
- [engine/paddle_engine.py:78-113](file://engine/paddle_engine.py#L78-L113)
- [engine/tests/fixtures/fake-cover-rows.json:1-14](file://engine/tests/fixtures/fake-cover-rows.json#L1-L14)

**Section sources**
- [engine/pipeline.py:30-60](file://engine/pipeline.py#L30-L60)
- [engine/paddle_engine.py:78-113](file://engine/paddle_engine.py#L78-L113)
- [engine/tests/fixtures/fake-cover-rows.json:1-14](file://engine/tests/fixtures/fake-cover-rows.json#L1-L14)

### Model Validation Procedures
- Dataset validation:
  - Dataset directory must exist.
  - At least two document-type folders with transcripts are required.
- Corpus validation:
  - Minimum transcript length enforced.
  - Corrections are merged only when they carry usable labels and transcripts.
- Train-time validation:
  - Stratified split when each class has at least two samples.
  - Metrics computed on held-out set before refitting on all data.
- Runtime validation:
  - Both artifacts must exist.
  - Load exceptions are swallowed to keep scans working.
  - Decision score and margin gates prevent filing uncertain guesses.

**Section sources**
- [engine/train.py:28-40](file://engine/train.py#L28-L40)
- [engine/train.py:42-56](file://engine/train.py#L42-L56)
- [engine/dataset.py:73-94](file://engine/dataset.py#L73-L94)
- [engine/classify.py:158-200](file://engine/classify.py#L158-L200)

### Rollback Strategies
- Immediate rollback:
  - Remove or rename `engine/models/classifier.pkl` and `engine/models/vectorizer.pkl`.
  - The runtime gate will skip the model and fall back to rules.
- Safe replacement:
  - Write new artifacts via `POST /train` only after verifying metrics.
  - Keep previous artifacts backed up until the new version is verified in production.
- Test isolation:
  - Tests monkeypatch artifact paths to a temporary directory so existing artifacts never influence test outcomes.

**Section sources**
- [engine/classify.py:158-200](file://engine/classify.py#L158-L200)
- [engine/tests/conftest.py:18-24](file://engine/tests/conftest.py#L18-L24)

### Guidelines for Model Deployment, Backup, and Compatibility Checks
- Deployment:
  - Use Docker Compose volumes for SQLite, uploaded covers, trained artifacts, and lexicon.
  - PaddleOCR weights are baked into the engine image; first-run download is avoided.
  - Warm the engine before peak traffic using `/warmup`.
- Backup:
  - Back up volumes before upgrades or removal.
  - Include `docclassifier-engine-models` and `docclassifier-engine-lexicon`.
- Compatibility:
  - Health endpoint reports engine name, version, models, device, and max dimension.
  - PaddleOCR contract errors indicate result shape changes; update the adapter if detected.
  - Schema validation ensures extracted fields match the expected output structure.

**Section sources**
- [README.md:96-137](file://README.md#L96-L137)
- [engine/api.py:28-40](file://engine/api.py#L28-L40)
- [engine/api.py:43-56](file://engine/api.py#L43-L56)
- [engine/paddle_engine.py:47-49](file://engine/paddle_engine.py#L47-L49)
- [engine/pipeline.py:148-153](file://engine/pipeline.py#L148-L153)

### Model Performance Monitoring, Degradation Detection, and Retraining Triggers
- Monitoring:
  - Engine info includes latency (`ms`) and page rotation.
  - Health endpoint exposes engine metadata and dataset path.
- Degradation detection:
  - Track validation accuracy and macro F1 after each train.
  - Compare against a baseline; trigger retrain when metrics drop below thresholds.
  - Monitor review queue growth and `reviewReasons` distribution for coverage drift.
- Retraining triggers:
  - Manual trigger via `POST /api/engine/train` from the UI.
  - Automated trigger based on accumulated corrections or scheduled cadence.
  - Rebuild lexicon via `POST /api/engine/lexicon` to improve spacing recognition.

**Section sources**
- [engine/api.py:28-40](file://engine/api.py#L28-L40)
- [engine/api.py:93-101](file://engine/api.py#L93-L101)
- [engine/train.py:64-75](file://engine/train.py#L64-L75)
- [server.ts:681-709](file://server.ts#L681-L709)

## Dependency Analysis
The following diagram shows key dependencies among modules involved in artifact handling and inference.

```mermaid
graph LR
API["engine/api.py"] --> PIPE["engine/pipeline.py"]
PIPE --> CLASSIFY["engine/classify.py"]
PIPE --> PADDLE["engine/paddle_engine.py"]
API --> TRAIN["engine/train.py"]
TRAIN --> DATASET["engine/dataset.py"]
CLASSIFY --> ARTIFACTS["engine/models/*.pkl"]
TRAIN --> ARTIFACTS
```

**Diagram sources**
- [engine/api.py:28-125](file://engine/api.py#L28-L125)
- [engine/pipeline.py:62-164](file://engine/pipeline.py#L62-L164)
- [engine/classify.py:39-41](file://engine/classify.py#L39-L41)
- [engine/train.py:22-76](file://engine/train.py#L22-L76)
- [engine/dataset.py:73-94](file://engine/dataset.py#L73-L94)

**Section sources**
- [engine/api.py:28-125](file://engine/api.py#L28-L125)
- [engine/pipeline.py:62-164](file://engine/pipeline.py#L62-L164)
- [engine/classify.py:39-41](file://engine/classify.py#L39-L41)
- [engine/train.py:22-76](file://engine/train.py#L22-L76)
- [engine/dataset.py:73-94](file://engine/dataset.py#L73-L94)

## Performance Considerations
- Lazy loading:
  - PaddleOCR is imported lazily; `/health` avoids heavy initialization.
  - `/warmup` preloads models to reduce first-request latency.
- Concurrency:
  - Paddle sessions are not thread-safe; concurrency is controlled by configuration.
- CPU optimization:
  - MKLDNN can be enabled where supported; otherwise defaults to safe settings.
- Artifact I/O:
  - Pickle load is guarded; failures degrade to rules-only without blocking scans.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
- Training fails:
  - Ensure dataset directory exists and contains at least two document-type folders with transcripts.
  - Verify transcripts meet minimum length requirements.
- Model not used:
  - Confirm both `classifier.pkl` and `vectorizer.pkl` exist.
  - Check that decision score and margin thresholds are satisfied.
- Paddle errors:
  - Contract errors indicate result shape changes; update the adapter accordingly.
  - Import or initialization errors surface as 503 responses.
- Lexicon rebuild:
  - Requires write access to the lexicon path and readable corrections file.

**Section sources**
- [engine/train.py:28-40](file://engine/train.py#L28-L40)
- [engine/classify.py:158-200](file://engine/classify.py#L158-L200)
- [engine/paddle_engine.py:47-49](file://engine/paddle_engine.py#L47-L49)
- [engine/paddle_engine.py:150-184](file://engine/paddle_engine.py#L150-L184)
- [engine/api.py:104-113](file://engine/api.py#L104-L113)

## Conclusion
The system keeps the trained classifier optional and strongly gated so that scans remain reliable even when artifacts are absent or stale. Artifacts are simple pickled scikit-learn objects under `engine/models/`, produced by a deterministic training pipeline that validates inputs and reports metrics. Deployment relies on Docker volumes and baked-in Paddle weights, with explicit backup and health reporting. Degradation is detected through metrics and operational signals, and retraining is triggered manually or automatically, followed by lexicon updates to improve spacing recognition.

[No sources needed since this section summarizes without analyzing specific files]

## Appendices

### Appendix A: Key Endpoints and Their Roles
- `/health`: Returns engine metadata, dataset path, and models path.
- `/warmup`: Preloads the OCR engine to avoid first-request penalty.
- `/process`: Processes an uploaded cover image and returns structured results.
- `/train`: Retrains the classifier over the corpus plus corrections.
- `/lexicon`: Rebuilds the re-spacing vocabulary from corrections.

**Section sources**
- [engine/api.py:28-125](file://engine/api.py#L28-L125)

### Appendix B: Configuration Variables Relevant to Artifacts
- `ENGINE_DATASET_DIR`: Dataset root used by training and lexicon rebuild.
- `ENGINE_LEXICON_PATH`: Path to the re-spacing vocabulary file.
- `ENGINE_DET_MODEL` / `ENGINE_REC_MODEL`: PaddleOCR model names.
- `ENGINE_DEVICE`: Device reported by the engine.
- `DATASET_DIR`: Where the application writes corrections.

**Section sources**
- [README.md:209-229](file://README.md#L209-L229)