# Learning Loop and Training

<cite>
**Referenced Files in This Document**
- [README.md](file://README.md)
- [engine/train.py](file://engine/train.py)
- [engine/classify.py](file://engine/classify.py)
- [engine/dataset.py](file://engine/dataset.py)
- [engine/api.py](file://engine/api.py)
- [engine/pipeline.py](file://engine/pipeline.py)
- [engine/normalize.py](file://engine/normalize.py)
- [engine/confidence.py](file://engine/confidence.py)
- [engine/extract.py](file://engine/extract.py)
- [migrations/004-field-corrections.ts](file://migrations/004-field-corrections.ts)
- [tools/eval.py](file://tools/eval.py)
- [engine/tests/test_dataset.py](file://engine/tests/test_dataset.py)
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
This document explains the learning loop that turns clerk corrections into training data, improves document-type classification, and expands the re-spacing vocabulary used to recover word gaps from OCR output. It covers dataset layout, correction collection, training data validation, classifier retraining, lexicon rebuilding, and guidelines for maintaining datasets and evaluating improvements.

The system has no language model in the read path. Recognition is performed by a local OCR engine; extraction uses deterministic rules and geometry. The only feedback mechanism is a clerk correcting a field, which is persisted and folded back into:
- A trained document-type classifier (optional), and
- A re-spacing lexicon that segments de-spaced capital runs.

## Project Structure
The learning loop spans several modules:
- Dataset assembly merges folder transcripts with corrections.
- Classification uses rules, custom keywords, and an optional linear model.
- Confidence assessment ensures uncertain results are surfaced for review.
- API endpoints expose training and lexicon rebuild operations.
- Evaluation tools measure agreement and silent errors.

```mermaid
graph TB
subgraph "Data"
DSET["dataset/<type>/<cover>.txt"]
CORR["dataset/corrections.jsonl"]
LEX["engine/lexicon.json"]
end
subgraph "Engine"
API["engine/api.py"]
PIPE["engine/pipeline.py"]
CLS["engine/classify.py"]
TRN["engine/train.py"]
DAT["engine/dataset.py"]
NORM["engine/normalize.py"]
CONF["engine/confidence.py"]
EXT["engine/extract.py"]
end
DB["SQLite: field_corrections"]
API --> PIPE
PIPE --> CLS
PIPE --> EXT
PIPE --> CONF
CLS --> NORM
EXT --> NORM
API --> TRN
API --> DAT
TRN --> DAT
DAT --> CORR
DAT --> LEX
API --> DB
```

**Diagram sources**
- [engine/api.py:93-113](file://engine/api.py#L93-L113)
- [engine/pipeline.py:62-163](file://engine/pipeline.py#L62-L163)
- [engine/classify.py:100-131](file://engine/classify.py#L100-L131)
- [engine/train.py:22-75](file://engine/train.py#L22-L75)
- [engine/dataset.py:73-136](file://engine/dataset.py#L73-L136)
- [engine/normalize.py:120-163](file://engine/normalize.py#L120-L163)
- [engine/confidence.py:38-104](file://engine/confidence.py#L38-L104)
- [engine/extract.py:141-163](file://engine/extract.py#L141-L163)

**Section sources**
- [README.md:139-185](file://README.md#L139-L185)
- [engine/api.py:93-113](file://engine/api.py#L93-L113)
- [engine/dataset.py:73-136](file://engine/dataset.py#L73-L136)

## Core Components
- Corrections persistence: Clerk edits create structured records including engine value, corrected value, raw transcript, and metadata.
- Corpus builder: Merges folder transcripts with corrections, filters invalid entries, and tracks per-class counts.
- Classifier trainer: Builds TF-IDF features, trains a linear SVM, reports validation metrics, and persists artifacts.
- Lexicon rebuilder: Extracts words from corrected values and writes an updated vocabulary for re-spacing.
- Classification pipeline: Applies rules, custom keywords, and optional model fallback with strict decision gates.
- Confidence assessment: Caps confidence, flags spacing uncertainty, and produces human-readable reasons.
- Field extraction: Uses label adjacency and regex over spaced/squashed views, integrates re-spacing via lexicon.

**Section sources**
- [migrations/004-field-corrections.ts:12-31](file://migrations/004-field-corrections.ts#L12-L31)
- [engine/dataset.py:34-94](file://engine/dataset.py#L34-L94)
- [engine/train.py:22-75](file://engine/train.py#L22-L75)
- [engine/classify.py:30-131](file://engine/classify.py#L30-L131)
- [engine/confidence.py:38-104](file://engine/confidence.py#L38-L104)
- [engine/extract.py:141-163](file://engine/extract.py#L141-L163)

## Architecture Overview
The learning loop connects clerks, storage, and two improvement paths:
- Document type classification: Retrain on corpus plus corrections.
- Re-spacing vocabulary: Add words from corrected values to segment de-spaced text.

```mermaid
sequenceDiagram
participant Clerk as "Clerk UI"
participant Server as "Server (correction endpoint)"
participant DB as "SQLite field_corrections"
participant FS as "dataset/corrections.jsonl"
participant TrainAPI as "POST /api/engine/train"
participant Train as "train_classifier()"
participant LexAPI as "POST /api/engine/lexicon"
participant Lex as "rebuild_lexicon()"
participant Model as "engine/models/*"
participant LexFile as "engine/lexicon.json"
Clerk->>Server : Submit field correction
Server->>DB : Insert row (engine_value, corrected_value, raw_text)
Server->>FS : Append JSON line
Note over FS : Available to next train/lexicon run
Clerk->>TrainAPI : Refine classifier
TrainAPI->>Train : build_corpus() + train
Train->>Model : Persist classifier.pkl, vectorizer.pkl
Train-->>TrainAPI : Metrics, datasetPath, artifacts
Clerk->>LexAPI : Rebuild lexicon
LexAPI->>Lex : Merge correctedValue words
Lex->>LexFile : Write updated vocabulary
Lex-->>LexAPI : Added words, previousWords
```

**Diagram sources**
- [migrations/004-field-corrections.ts:12-31](file://migrations/004-field-corrections.ts#L12-L31)
- [engine/api.py:93-113](file://engine/api.py#L93-L113)
- [engine/train.py:22-75](file://engine/train.py#L22-L75)
- [engine/dataset.py:73-136](file://engine/dataset.py#L73-L136)

## Detailed Component Analysis

### Correction Collection and Validation
- Each correction includes:
  - Engine’s original value and the clerk’s corrected value.
  - Raw transcript used during recognition.
  - Metadata such as operator name and timestamps.
- The app appends a JSON line to `dataset/corrections.jsonl` alongside database insertion.
- The corpus builder tolerates partial or malformed lines and skips records without usable transcripts or valid labels.

```mermaid
flowchart TD
Start(["Correction received"]) --> StoreDB["Insert into field_corrections"]
StoreDB --> AppendJSONL["Append JSON line to corrections.jsonl"]
AppendJSONL --> Validate{"Has label and transcript?"}
Validate --> |No| Skip["Skip for training"]
Validate --> |Yes| Include["Include in corpus"]
Skip --> End(["Done"])
Include --> End
```

**Diagram sources**
- [migrations/004-field-corrections.ts:12-31](file://migrations/004-field-corrections.ts#L12-L31)
- [engine/dataset.py:54-94](file://engine/dataset.py#L54-L94)

**Section sources**
- [migrations/004-field-corrections.ts:12-31](file://migrations/004-field-corrections.ts#L12-L31)
- [engine/dataset.py:54-94](file://engine/dataset.py#L54-L94)
- [engine/tests/test_dataset.py:33-80](file://engine/tests/test_dataset.py#L33-L80)

### Dataset Layout and Corpus Assembly
- Folder-per-type corpus: One directory per document type, one `.txt` transcript per cover.
- Corrections file: `dataset/corrections.jsonl` accumulates all clerk corrections.
- Corpus builder:
  - Reads all `.txt` files under each type folder.
  - Filters short transcripts below a minimum length.
  - Appends corrections with valid labels and transcripts.
  - Tracks per-class counts and total corrections.

```mermaid
flowchart TD
Root["dataset/"] --> Types["Type folders (*.txt)"]
Root --> Corr["corrections.jsonl"]
Types --> Build["build_corpus()"]
Corr --> Build
Build --> Corpus["Corpus(texts, labels, per_class, corrections)"]
```

**Diagram sources**
- [engine/dataset.py:73-94](file://engine/dataset.py#L73-L94)

**Section sources**
- [README.md:162-185](file://README.md#L162-L185)
- [engine/dataset.py:73-94](file://engine/dataset.py#L73-L94)

### Classifier Retraining Process
- Inputs:
  - Folder transcripts and corrections assembled by `build_corpus`.
- Processing:
  - Validates at least two classes exist.
  - Vectorizes text using character n-grams.
  - Splits into train/test with stratification when possible.
  - Trains a linear SVM, computes validation metrics, then refits on full data.
- Outputs:
  - Model and vectorizer artifacts written to `engine/models/`.
  - Summary including documents, classes, per-class counts, corrections count, accuracy, macro F1, dataset path, and artifact paths.

```mermaid
flowchart TD
Start(["train_classifier(dataset_dir)"]) --> CheckDir{"Directory exists?"}
CheckDir --> |No| Err["Raise ValueError"]
CheckDir --> |Yes| Build["build_corpus(root)"]
Build --> Validate{"At least 2 classes?"}
Validate --> |No| Err2["Raise ValueError"]
Validate --> |Yes| Vectorize["TfidfVectorizer(char_wb, 3-5)"]
Vectorize --> Split["train_test_split(stratify if balanced)"]
Split --> Fit["LinearSVC.fit(train)"]
Fit --> Eval["classification_report(test)"]
Eval --> Refit["model.fit(full)"]
Refit --> Save["Persist classifier.pkl, vectorizer.pkl"]
Save --> Report["Return metrics and artifacts"]
```

**Diagram sources**
- [engine/train.py:22-75](file://engine/train.py#L22-L75)

**Section sources**
- [engine/train.py:22-75](file://engine/train.py#L22-L75)

### Lexicon Rebuilding Mechanism
- Purpose: Expand vocabulary for re-spacing de-spaced OCR runs.
- Source: Words extracted from `correctedValue` fields in corrections.
- Constraints:
  - Only words within a defined length range are added.
  - Existing lexicon words are preserved.
- Output:
  - Updated `engine/lexicon.json` with versioned payload and sorted words.
  - Cache cleared so subsequent reads use the new vocabulary immediately.

```mermaid
flowchart TD
Start(["rebuild_lexicon(root, lexicon_path)"]) --> Load["Load existing lexicon"]
Load --> Iterate["Iterate corrections.jsonl"]
Iterate --> Extract["Extract words from correctedValue"]
Extract --> Filter{"Length within bounds and not present?"}
Filter --> |Yes| Add["Add to set"]
Filter --> |No| Next["Skip"]
Add --> Next
Next --> Write["Write lexicon.json (version, words, note)"]
Write --> Clear["Clear load_lexicon cache"]
Clear --> Return["Return stats: words, added, previousWords, lexiconPath"]
```

**Diagram sources**
- [engine/dataset.py:97-136](file://engine/dataset.py#L97-L136)
- [engine/normalize.py:62-69](file://engine/normalize.py#L62-L69)

**Section sources**
- [engine/dataset.py:97-136](file://engine/dataset.py#L97-L136)
- [engine/normalize.py:62-69](file://engine/normalize.py#L62-L69)
- [engine/tests/test_dataset.py:81-122](file://engine/tests/test_dataset.py#L81-L122)

### Relationship Between Field Corrections, Type Classification, and Re-spacing
- Field corrections provide:
  - Corrected values that seed the re-spacing lexicon.
  - Raw transcripts that become training samples for the classifier.
- Improved type classification:
  - More corrections increase class balance and signal, improving validation metrics.
  - The model is only used as a fallback after rules and custom keywords fail.
- Re-spacing vocabulary expansion:
  - New words enable segmentation of de-spaced runs like “SANJOSECIS” → “SAN JOSE CIS”.
  - Uncertain spacing remains flagged when segmentation fails, ensuring clerks see raw reads instead of confident guesses.

```mermaid
graph LR
COR["Field corrections"] --> LEX["Re-spacing lexicon"]
COR --> CLASS["Document type classifier"]
LEX --> RES["Respace tokens/values"]
CLASS --> TYPE["Type verdict (fallback)"]
RES --> EXTRACT["Field extraction"]
TYPE --> CONF["Confidence assessment"]
EXTRACT --> CONF
```

**Diagram sources**
- [engine/classify.py:100-131](file://engine/classify.py#L100-L131)
- [engine/normalize.py:120-163](file://engine/normalize.py#L120-L163)
- [engine/extract.py:141-163](file://engine/extract.py#L141-L163)
- [engine/confidence.py:38-104](file://engine/confidence.py#L38-L104)

**Section sources**
- [engine/classify.py:100-131](file://engine/classify.py#L100-L131)
- [engine/normalize.py:120-163](file://engine/normalize.py#L120-L163)
- [engine/extract.py:141-163](file://engine/extract.py#L141-L163)
- [engine/confidence.py:38-104](file://engine/confidence.py#L38-L104)

### Confidence Assessment and Review Reasons
- Overall confidence is capped at medium until blind-set calibration exists.
- Reasons include blank covers, unknown types, missing required fields, spacing uncertainty, low-confidence evidence, and incomplete volume stamps.
- Model-derived type labels always trigger a review reason because they are guesses with margins rather than printed evidence.

```mermaid
flowchart TD
Start(["Assess extraction"]) --> Blank{"Blank cover?"}
Blank --> |Yes| Low["confidence=low, reasons=[blank_cover]"]
Blank --> |No| Unknown{"document_type == UNKNOWN?"}
Unknown --> |Yes| AddReason["reasons.append('unknown_type')"]
Unknown --> |No| FromModel{"from_model?"}
FromModel --> |Yes| AddReason2["reasons.append('low_confidence:documentType')"]
FromModel --> |No| Fields["Per-field scoring"]
AddReason --> Fields
AddReason2 --> Fields
Fields --> Cap["Cap overall confidence at medium"]
Cap --> End(["Assessment"])
```

**Diagram sources**
- [engine/confidence.py:38-104](file://engine/confidence.py#L38-L104)

**Section sources**
- [engine/confidence.py:38-104](file://engine/confidence.py#L38-L104)

### API Endpoints for Learning Operations
- `/api/engine/train`:
  - Retrains the classifier on the configured dataset directory.
  - Returns metrics, dataset path, and artifact paths.
- `/api/engine/lexicon`:
  - Rebuilds the lexicon from corrections and writes the updated vocabulary.
  - Returns word counts and added terms.

```mermaid
sequenceDiagram
participant Client as "Client"
participant Router as "FastAPI Router"
participant Train as "train_classifier"
participant Lex as "rebuild_lexicon"
Client->>Router : POST /api/engine/train
Router->>Train : train_classifier(dataset_dir)
Train-->>Router : {documents, classes, perClass, corrections, validation, datasetPath, artifacts}
Router-->>Client : JSON response
Client->>Router : POST /api/engine/lexicon
Router->>Lex : rebuild_lexicon(dataset_dir, lexicon_path)
Lex-->>Router : {words, added, previousWords, lexiconPath}
Router-->>Client : JSON response
```

**Diagram sources**
- [engine/api.py:93-113](file://engine/api.py#L93-L113)
- [engine/train.py:22-75](file://engine/train.py#L22-L75)
- [engine/dataset.py:97-136](file://engine/dataset.py#L97-L136)

**Section sources**
- [engine/api.py:93-113](file://engine/api.py#L93-L113)

## Dependency Analysis
Key dependencies and relationships:
- `train.py` depends on `classify.py` for model/artifact paths and `dataset.py` for corpus assembly.
- `classify.py` depends on `lineset.py`, `normalize.py`, and optional model artifacts.
- `pipeline.py` orchestrates preprocessing, reading, classification, extraction, and assessment.
- `normalize.py` provides digit folding, squashing, and lexicon-based re-spacing.
- `confidence.py` consumes extraction and lineset to produce ratings and reasons.
- `extract.py` uses normalization and lineset geometry to extract fields and record evidence.

```mermaid
graph TB
TRN["engine/train.py"] --> CLS["engine/classify.py"]
TRN --> DAT["engine/dataset.py"]
PIPE["engine/pipeline.py"] --> CLS
PIPE --> EXT["engine/extract.py"]
PIPE --> CONF["engine/confidence.py"]
CLS --> NORM["engine/normalize.py"]
EXT --> NORM
API["engine/api.py"] --> TRN
API --> PIPE
```

**Diagram sources**
- [engine/train.py:18-19](file://engine/train.py#L18-L19)
- [engine/classify.py:27-28](file://engine/classify.py#L27-L28)
- [engine/pipeline.py:21-27](file://engine/pipeline.py#L21-L27)
- [engine/extract.py:23-30](file://engine/extract.py#L23-L30)
- [engine/api.py:19-20](file://engine/api.py#L19-L20)

**Section sources**
- [engine/train.py:18-19](file://engine/train.py#L18-L19)
- [engine/classify.py:27-28](file://engine/classify.py#L27-L28)
- [engine/pipeline.py:21-27](file://engine/pipeline.py#L21-L27)
- [engine/extract.py:23-30](file://engine/extract.py#L23-L30)
- [engine/api.py:19-20](file://engine/api.py#L19-L20)

## Performance Considerations
- Training cost:
  - TF-IDF vectorization scales with corpus size; keep transcripts concise and relevant.
  - Stratified split requires sufficient samples per class; otherwise, stratification is disabled.
- Runtime classification:
  - Rules and custom keywords are fast; model fallback incurs I/O and inference overhead.
  - Decision gates prevent filing uncertain model guesses.
- Lexicon rebuild:
  - Word extraction is lightweight; writing and cache clearing are cheap.
- Confidence capping:
  - Prevents overconfident automation; encourages review for uncertain cases.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- No model artifacts found:
  - Ensure `engine/models/` contains `classifier.pkl` and `vectorizer.pkl` produced by training.
  - If absent, classification falls back to rules and custom keywords; model-derived type will be skipped.
- Insufficient classes for training:
  - At least two document-type folders with transcripts are required; otherwise, training raises an error.
- Corrupted corrections file:
  - Malformed lines are skipped; ensure each line is valid JSON.
- Lexicon write failures:
  - Verify write permissions for the lexicon path; the API returns an error if writing fails.
- High silent wrong rate:
  - Use evaluation tooling to identify fields where wrong values were not flagged; improve rules or add corrections.

**Section sources**
- [engine/train.py:37-40](file://engine/train.py#L37-L40)
- [engine/dataset.py:54-70](file://engine/dataset.py#L54-L70)
- [engine/api.py:104-113](file://engine/api.py#L104-L113)
- [tools/eval.py:75-126](file://tools/eval.py#L75-L126)

## Conclusion
The learning loop transforms clerk corrections into actionable training signals:
- Corrections enrich the corpus for document-type classification.
- Corrected values expand the re-spacing lexicon, improving segmentation of de-spaced OCR runs.
- Strict confidence gating ensures uncertain results are reviewed rather than auto-filed.
Maintain clean datasets, regularly retrain the classifier, and rebuild the lexicon to sustain improvements. Evaluate performance using the provided tools to track agreement rates and silent errors.

[No sources needed since this section summarizes without analyzing specific files]

## Appendices

### Guidelines for Maintaining Training Datasets
- Keep transcripts accurate and representative of real covers.
- Avoid adding noisy or ambiguous samples; prefer high-quality corrections.
- Maintain balanced representation across document types to support stratified splits.
- Periodically review `corrections.jsonl` for duplicates or malformed entries.

[No sources needed since this section provides general guidance]

### Evaluating Model Improvements
- Use the evaluation script to compute per-field agreement and silent wrong counts.
- Track changes in validation metrics returned by training (accuracy, macro F1).
- Monitor review reasons to ensure uncertain cases are surfaced appropriately.

**Section sources**
- [tools/eval.py:75-126](file://tools/eval.py#L75-L126)
- [engine/train.py:64-75](file://engine/train.py#L64-L75)

### Managing the Feedback Loop Between Clerks and Automated Systems
- Encourage clerks to correct fields consistently; corrections drive both classification and lexicon growth.
- Expose training and lexicon endpoints securely; require appropriate tokens.
- Schedule periodic retraining and lexicon rebuilds to incorporate accumulated corrections.
- Review confidence reasons and adjust rules or keywords when patterns emerge.

**Section sources**
- [README.md:139-160](file://README.md#L139-L160)
- [engine/api.py:93-113](file://engine/api.py#L93-L113)