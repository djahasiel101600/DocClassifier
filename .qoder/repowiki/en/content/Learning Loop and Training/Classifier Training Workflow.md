# Classifier Training Workflow

<cite>
**Referenced Files in This Document**
- [train.py](file://engine/train.py)
- [classify.py](file://engine/classify.py)
- [dataset.py](file://engine/dataset.py)
- [api.py](file://engine/api.py)
- [pipeline.py](file://engine/pipeline.py)
- [confidence.py](file://engine/confidence.py)
- [extract.py](file://engine/extract.py)
- [normalize.py](file://engine/normalize.py)
- [preprocess.py](file://engine/preprocess.py)
- [test_pipeline.py](file://engine/tests/test_pipeline.py)
- [conftest.py](file://engine/tests/conftest.py)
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
This document explains the classifier training workflow for cover-type classification. It covers corpus assembly from folder-based transcripts and clerk corrections, TF-IDF vectorization, SVM model training, validation metrics, stratified train-test split strategy, model serialization, artifact management, and deployment behavior. It also documents configuration options for vectorizer parameters, model selection criteria, and thresholds used during inference.

## Project Structure
The training pipeline is implemented in Python under engine/. The HTTP surface exposes a training endpoint that delegates to the training module. The runtime uses rule-based classification with an optional trained classifier fallback.

```mermaid
graph TB
subgraph "Engine"
API["engine/api.py<br/>HTTP endpoints"]
Train["engine/train.py<br/>Training entry"]
Dataset["engine/dataset.py<br/>Corpus assembly"]
Classify["engine/classify.py<br/>Rules + optional model"]
Pipeline["engine/pipeline.py<br/>Orchestration"]
Confidence["engine/confidence.py<br/>Assessment"]
Extract["engine/extract.py<br/>Field extraction"]
Normalize["engine/normalize.py<br/>Text normalization"]
Preprocess["engine/preprocess.py<br/>Image preprocessing"]
end
subgraph "Runtime Artifacts"
Models["engine/models/<br/>classifier.pkl, vectorizer.pkl"]
Lexicon["engine/lexicon.json<br/>Re-spacing vocabulary"]
end
API --> Train
Train --> Dataset
Train --> Models
API --> Pipeline
Pipeline --> Classify
Pipeline --> Extract
Pipeline --> Confidence
Classify --> Models
Normalize --> Lexicon
```

**Diagram sources**
- [api.py:93-126](file://engine/api.py#L93-L126)
- [train.py:22-76](file://engine/train.py#L22-L76)
- [dataset.py:73-94](file://engine/dataset.py#L73-L94)
- [classify.py:39-41](file://engine/classify.py#L39-L41)
- [pipeline.py:62-164](file://engine/pipeline.py#L62-L164)

**Section sources**
- [api.py:1-126](file://engine/api.py#L1-L126)
- [train.py:1-76](file://engine/train.py#L1-L76)
- [dataset.py:1-137](file://engine/dataset.py#L1-L137)
- [classify.py:1-222](file://engine/classify.py#L1-L222)
- [pipeline.py:1-164](file://engine/pipeline.py#L1-L164)

## Core Components
- Corpus assembly: Reads per-folder text files and correction records into a balanced corpus.
- Vectorization: Builds TF-IDF features using character n-grams.
- Model training: Trains a linear SVM on the training split, evaluates on held-out data, then refits on all data.
- Validation metrics: Accuracy and macro F1 computed via classification report.
- Serialization: Pickles model and vectorizer into engine/models/.
- Inference gating: Uses decision scores and margin thresholds to decide whether to accept a model guess.

**Section sources**
- [dataset.py:34-94](file://engine/dataset.py#L34-L94)
- [train.py:22-76](file://engine/train.py#L22-L76)
- [classify.py:158-200](file://engine/classify.py#L158-L200)

## Architecture Overview
The training flow is exposed over HTTP and executed by the engine. The server proxies authenticated requests to the engine’s /train endpoint.

```mermaid
sequenceDiagram
participant Client as "Client"
participant Server as "server.ts<br/>/api/engine/train"
participant EngineAPI as "engine/api.py<br/>POST /train"
participant Trainer as "engine/train.py<br/>train_classifier"
participant Corpus as "engine/dataset.py<br/>build_corpus"
participant Artifacts as "engine/models/"
Client->>Server : POST /api/engine/train (token)
Server->>EngineAPI : POST /train {datasetPath}
EngineAPI->>Trainer : train_classifier(dataset_dir)
Trainer->>Corpus : build_corpus(root)
Corpus-->>Trainer : texts, labels, per_class
Trainer->>Trainer : TfidfVectorizer.fit_transform(texts)
Trainer->>Trainer : train_test_split(stratify if possible)
Trainer->>Trainer : LinearSVC.fit(train), predict(test)
Trainer->>Trainer : classification_report(test_y, predicted)
Trainer->>Artifacts : pickle.dump(model, vectorizer)
Trainer-->>EngineAPI : {documents, classes, perClass, corrections,<br/>validation : {accuracy,macroF1}, datasetPath, artifacts}
EngineAPI-->>Server : JSON response
Server-->>Client : JSON response
```

**Diagram sources**
- [server.ts:681-722](file://server.ts#L681-L722)
- [api.py:93-126](file://engine/api.py#L93-L126)
- [train.py:22-76](file://engine/train.py#L22-L76)
- [dataset.py:73-94](file://engine/dataset.py#L73-L94)

## Detailed Component Analysis

### Corpus Assembly
- Sources:
  - Folder corpus: one directory per document type, each containing .txt transcripts.
  - Corrections export: corrections.jsonl appended by the API when clerks correct fields; includes rawText and documentType.
- Filtering:
  - Minimum transcript length enforced.
  - Unknown or empty labels are skipped.
- Output:
  - A Corpus object with texts, labels, per_class counts, and correction count.

```mermaid
flowchart TD
Start(["Start build_corpus"]) --> ScanFolders["Scan dataset root folders"]
ScanFolders --> ReadTXT["Read *.txt per folder"]
ReadTXT --> FilterLen{"Length >= MIN_DOCUMENT_CHARS?"}
FilterLen --> |No| Skip["Skip file"]
FilterLen --> |Yes| Add["Add to corpus with label=folder.name"]
Add --> NextFile{"More files?"}
NextFile --> |Yes| ReadTXT
NextFile --> |No| LoadCorrections["Load corrections.jsonl"]
LoadCorrections --> ParseLine{"Valid JSON record?"}
ParseLine --> |No| SkipCorr["Skip line"]
ParseLine --> |Yes| CheckFields{"Has label and usable transcript?"}
CheckFields --> |No| SkipCorr
CheckFields --> |Yes| AddCorr["Add transcript with label"]
AddCorr --> Return(["Return Corpus"])
```

**Diagram sources**
- [dataset.py:73-94](file://engine/dataset.py#L73-L94)

**Section sources**
- [dataset.py:34-94](file://engine/dataset.py#L34-L94)

### TF-IDF Vectorization
- Analyzer: character word-boundary n-grams.
- N-gram range: (3, 5).
- Minimum document frequency: 2.
- Fit-transformed on assembled corpus texts.

Configuration options:
- analyzer, ngram_range, min_df are set explicitly in the trainer.

**Section sources**
- [train.py:42-43](file://engine/train.py#L42-L43)

### Stratified Train-Test Split Strategy
- Test size: 0.25.
- Random seed: 13.
- Stratification: Enabled only if every class has at least two samples; otherwise disabled.

Rationale:
- Ensures representative distribution across classes when feasible.
- Falls back to non-stratified split when any class is too small.

**Section sources**
- [train.py:45-49](file://engine/train.py#L45-L49)

### SVM Model Training and Refit
- Model: LinearSVC (default settings).
- Process:
  - Fit on training split.
  - Predict on test split.
  - Compute classification report on test predictions.
  - Refit on full dataset after validation recorded.

**Section sources**
- [train.py:50-56](file://engine/train.py#L50-L56)

### Validation Metrics
- Metrics returned:
  - accuracy
  - macroF1 (from macro avg f1-score)
- Computed via classification_report with zero_division=0.

Interpretation:
- accuracy reflects overall correctness on held-out data.
- macroF1 averages F1 across classes equally, useful for imbalanced datasets.

**Section sources**
- [train.py:52-53](file://engine/train.py#L52-L53)
- [train.py:69-72](file://engine/train.py#L69-L72)

### Model Serialization and Artifact Management
- Artifacts written to engine/models/:
  - classifier.pkl (model)
  - vectorizer.pkl (vectorizer)
- Only produced by this module; not accepted from uploads.
- Runtime loads artifacts lazily; absent artifacts mean no model fallback.

Artifact paths:
- MODEL_DIR = engine/models
- _MODEL_PATH = engine/models/classifier.pkl
- _VECTORIZER_PATH = engine/models/vectorizer.pkl

**Section sources**
- [train.py:58-62](file://engine/train.py#L58-L62)
- [classify.py:39-41](file://engine/classify.py#L39-L41)

### Deployment and Inference Gating
- Classification order:
  1. Rule-based matching on spaced text.
  2. Rule-based matching on squashed text.
  3. Custom keyword matches from schema.
  4. Optional trained classifier fallback.
- Decision gate:
  - Requires best score above MIN_DECISION_SCORE (0.0).
  - Requires margin between top and runner-up above MIN_MARGIN (0.35).
- Confidence:
  - Logistic transform of margin; not calibrated probability.
  - Always marked as from_model so review is forced.

Thresholds:
- MIN_DECISION_SCORE = 0.0
- MIN_MARGIN = 0.35

Behavior:
- If artifacts missing or exception occurs, fallback returns None and caller treats as UNKNOWN.
- Model verdict never filed silently; always flagged for review.

**Section sources**
- [classify.py:100-131](file://engine/classify.py#L100-L131)
- [classify.py:158-200](file://engine/classify.py#L158-L200)
- [confidence.py:56-63](file://engine/confidence.py#L56-L63)

### Configuration Options
- Vectorizer parameters:
  - analyzer="char_wb"
  - ngram_range=(3, 5)
  - min_df=2
- Model selection:
  - LinearSVC default hyperparameters.
- Training/validation thresholds:
  - Stratification enabled when min per-class count >= 2.
  - Test size 0.25, random_state 13.
  - Zero division handled as 0.
- Inference thresholds:
  - MIN_DECISION_SCORE = 0.0
  - MIN_MARGIN = 0.35
- Image preprocessing:
  - Max dimension configurable via ENGINE_MAX_DIMENSION; defaults to 1600, minimum 640.
- Lexicon path:
  - Overridable via ENGINE_LEXICON_PATH; defaults to engine/lexicon.json.

**Section sources**
- [train.py:42-53](file://engine/train.py#L42-L53)
- [classify.py:43-51](file://engine/classify.py#L43-L51)
- [preprocess.py:22-32](file://engine/preprocess.py#L22-L32)
- [normalize.py:24-27](file://engine/normalize.py#L24-L27)

### Training Outputs and Performance Interpretation
- Response fields:
  - documents: total number of transcripts used.
  - classes: number of unique labels.
  - perClass: counts per label.
  - corrections: number of correction records included.
  - validation.accuracy: held-out accuracy rounded to 3 decimals.
  - validation.macroF1: macro average F1 rounded to 3 decimals.
  - datasetPath: resolved dataset directory.
  - artifacts: absolute paths to serialized model and vectorizer.

Interpretation guidance:
- Use accuracy for overall performance.
- Use macroF1 to assess balance across classes.
- Review perClass to detect imbalance; consider retraining with more samples for minority classes.
- Artifacts indicate where models were saved; ensure they persist across deployments.

**Section sources**
- [train.py:64-75](file://engine/train.py#L64-L75)

### Example Training Flow (Conceptual)
```mermaid
flowchart TD
A["Prepare dataset/<br/>folders + corrections.jsonl"] --> B["POST /api/engine/train"]
B --> C["Engine builds corpus"]
C --> D["TF-IDF vectorize"]
D --> E["Stratified split (if possible)"]
E --> F["Train LinearSVC"]
F --> G["Evaluate on test split"]
G --> H["Refit on full data"]
H --> I["Serialize artifacts"]
I --> J["Return metrics and artifact paths"]
```

[No sources needed since this diagram shows conceptual workflow, not actual code structure]

## Dependency Analysis
Key dependencies and relationships:
- api.py trains via train.py.
- train.py depends on dataset.py for corpus assembly and writes artifacts consumed by classify.py.
- classify.py optionally loads artifacts and gates decisions with thresholds.
- pipeline.py orchestrates classification, extraction, and assessment.
- confidence.py caps overall confidence and adds review reasons when model was used.

```mermaid
graph LR
API["engine/api.py"] --> TRAIN["engine/train.py"]
TRAIN --> DATASET["engine/dataset.py"]
TRAIN --> ARTIFACTS["engine/models/*"]
PIPELINE["engine/pipeline.py"] --> CLASSIFY["engine/classify.py"]
CLASSIFY --> ARTIFACTS
PIPELINE --> EXTRACT["engine/extract.py"]
PIPELINE --> CONF["engine/confidence.py"]
NORMALIZE["engine/normalize.py"] --> LEXICON["engine/lexicon.json"]
PREPROCESS["engine/preprocess.py"] --> IMAGE["Pillow/OpenCV"]
```

**Diagram sources**
- [api.py:93-126](file://engine/api.py#L93-L126)
- [train.py:22-76](file://engine/train.py#L22-L76)
- [classify.py:39-41](file://engine/classify.py#L39-L41)
- [pipeline.py:62-164](file://engine/pipeline.py#L62-L164)

**Section sources**
- [api.py:1-126](file://engine/api.py#L1-L126)
- [train.py:1-76](file://engine/train.py#L1-L76)
- [classify.py:1-222](file://engine/classify.py#L1-L222)
- [pipeline.py:1-164](file://engine/pipeline.py#L1-L164)

## Performance Considerations
- Vectorizer complexity scales with number of documents and vocabulary size; character n-grams increase feature space but improve robustness to spacing issues.
- Stratified split reduces variance in evaluation when classes have sufficient samples.
- LinearSVC is efficient for high-dimensional sparse features typical of TF-IDF.
- Image preprocessing caps memory usage; max dimension can be tuned via environment variable.
- Lexicon rebuild improves re-spacing quality without affecting model directly.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- Missing artifacts:
  - Ensure engine/models/ contains classifier.pkl and vectorizer.pkl.
  - Absent artifacts cause fallback to return None; classification falls back to rules or UNKNOWN.
- Insufficient classes:
  - Training requires at least two distinct labels; otherwise raises ValueError.
- Small class sizes:
  - Stratification disabled when any class has fewer than two samples; consider adding more samples.
- Non-image upload:
  - Preprocessing rejects invalid images; ensure valid JPEG/PNG/WebP.
- Token authorization:
  - Server requires OCR_TRAINING_TOKEN; missing or mismatched token returns 403.

**Section sources**
- [train.py:28-40](file://engine/train.py#L28-L40)
- [classify.py:164-175](file://engine/classify.py#L164-L175)
- [preprocess.py:44-48](file://engine/preprocess.py#L44-L48)
- [server.ts:437-450](file://server.ts#L437-L450)

## Conclusion
The classifier training workflow assembles a corpus from folder transcripts and corrections, vectorizes text with TF-IDF, trains a linear SVM, validates with accuracy and macro F1, and serializes artifacts for runtime use. Inference gates model guesses behind strict decision and margin thresholds, ensuring conservative classification and mandatory review when the model answers. Configuration options allow tuning vectorizer parameters, image preprocessing, and lexicon paths. Proper artifact management and authentication ensure safe deployment and operation.

[No sources needed since this section summarizes without analyzing specific files]

## Appendices

### API Endpoints Summary
- POST /api/engine/train:
  - Authenticated via x-training-token header.
  - Proxies to engine POST /train with datasetPath.
  - Returns training metrics and artifact paths.

**Section sources**
- [server.ts:681-722](file://server.ts#L681-L722)
- [api.py:93-126](file://engine/api.py#L93-L126)

### Testing Notes
- Tests isolate trained classifier artifacts by pointing to a temporary path that cannot exist.
- Gate logic is covered directly in tests to ensure deterministic behavior.

**Section sources**
- [conftest.py:1-24](file://engine/tests/conftest.py#L1-L24)
- [test_pipeline.py:195-231](file://engine/tests/test_pipeline.py#L195-L231)