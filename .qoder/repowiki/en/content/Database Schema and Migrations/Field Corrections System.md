# Field Corrections System

<cite>
**Referenced Files in This Document**
- [server.ts](file://server.ts)
- [004-field-corrections.ts](file://migrations/004-field-corrections.ts)
- [dataset.py](file://engine/dataset.py)
- [train.py](file://engine/train.py)
- [api.py](file://engine/api.py)
- [confidence.py](file://engine/confidence.py)
- [ReviewLinePanel.tsx](file://src/components/ReviewLinePanel.tsx)
- [test_dataset.py](file://engine/tests/test_dataset.py)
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
The field corrections system captures manual overrides made by clerks during review and turns them into durable training signals. Each correction records what the engine produced, what the clerk changed it to, and the surrounding transcript. Corrections are persisted in a relational table for auditability and exported line-by-line into a JSONL file that feeds both the classifier trainer and the re-spacing lexicon. The result is a closed learning loop: human feedback improves future classification and text segmentation without requiring a live model in the runtime.

## Project Structure
The corrections workflow spans the Express server, the SQLite schema, the Python engine’s dataset builder, and the UI review panel.

```mermaid
graph TB
subgraph "Frontend"
Review["ReviewLinePanel.tsx"]
end
subgraph "Express Server"
API["server.ts<br/>correction endpoint"]
CorpusAPI["server.ts<br/>/api/engine/corpus"]
TrainProxy["server.ts<br/>/api/engine/train"]
LexiconProxy["server.ts<br/>/api/engine/lexicon"]
end
subgraph "Storage"
DB["SQLite<br/>field_corrections"]
JSONL["dataset/corrections.jsonl"]
end
subgraph "Python Engine"
Dataset["engine/dataset.py<br/>build_corpus / rebuild_lexicon"]
Trainer["engine/train.py<br/>train_classifier"]
EngineAPI["engine/api.py<br>/train, /lexicon"]
end
Review --> API
API --> DB
API --> JSONL
CorpusAPI --> JSONL
TrainProxy --> EngineAPI
EngineAPI --> Trainer
Trainer --> Dataset
LexiconProxy --> EngineAPI
EngineAPI --> Dataset
```

**Diagram sources**
- [server.ts:1590-1691](file://server.ts#L1590-L1691)
- [server.ts:552-593](file://server.ts#L552-L593)
- [server.ts:681-722](file://server.ts#L681-L722)
- [server.ts:724-747](file://server.ts#L724-L747)
- [004-field-corrections.ts:12-31](file://migrations/004-field-corrections.ts#L12-L31)
- [dataset.py:54-94](file://engine/dataset.py#L54-L94)
- [dataset.py:97-136](file://engine/dataset.py#L97-L136)
- [train.py:22-75](file://engine/train.py#L22-L75)
- [api.py:93-113](file://engine/api.py#L93-L113)

**Section sources**
- [server.ts:1590-1691](file://server.ts#L1590-L1691)
- [server.ts:552-593](file://server.ts#L552-L593)
- [server.ts:681-722](file://server.ts#L681-L722)
- [server.ts:724-747](file://server.ts#L724-L747)
- [004-field-corrections.ts:12-31](file://migrations/004-field-corrections.ts#L12-L31)
- [dataset.py:54-94](file://engine/dataset.py#L54-L94)
- [dataset.py:97-136](file://engine/dataset.py#L97-L136)
- [train.py:22-75](file://engine/train.py#L22-L75)
- [api.py:93-113](file://engine/api.py#L93-L113)

## Core Components
- Correction capture and validation: The server validates incoming changes, maps allowed fields, rejects unchanged values, and persists both the binder update and the correction record.
- Correction export: Every accepted change is appended to `dataset/corrections.jsonl` with metadata including the original engine value, corrected value, document type, raw transcript, operator name, and an export marker.
- Corpus assembly: The engine reads the folder corpus plus `corrections.jsonl`, filters invalid or incomplete rows, and builds a balanced training set.
- Classifier training: The trainer vectorizes transcripts, evaluates on a held-out split, refits on all data, and writes artifacts consumed at runtime.
- Lexicon rebuild: Words from corrected values are merged into the re-spacing vocabulary so subsequent OCR reads can segment compound words correctly.
- Confidence and review: Per-field confidence and explicit review reasons guide clerks to correct uncertain or missing fields.

**Section sources**
- [server.ts:1590-1691](file://server.ts#L1590-L1691)
- [dataset.py:54-94](file://engine/dataset.py#L54-L94)
- [dataset.py:97-136](file://engine/dataset.py#L97-L136)
- [train.py:22-75](file://engine/train.py#L22-L75)
- [api.py:93-113](file://engine/api.py#L93-L113)
- [confidence.py:1-40](file://engine/confidence.py#L1-L40)
- [ReviewLinePanel.tsx:1-308](file://src/components/ReviewLinePanel.tsx#L1-L308)

## Architecture Overview
The corrections flow connects user actions to durable storage and to two downstream learning paths: document-type classification and text segmentation.

```mermaid
sequenceDiagram
participant Clerk as "Clerk"
participant UI as "ReviewLinePanel.tsx"
participant Server as "server.ts"
participant DB as "SQLite"
participant FS as "corrections.jsonl"
participant EngineAPI as "engine/api.py"
participant Trainer as "engine/train.py"
participant Dataset as "engine/dataset.py"
Clerk->>UI : "Edit field(s)"
UI->>Server : "PATCH /api/binders/ : id/correction"
Server->>DB : "Validate and insert field_corrections"
Server->>FS : "Append JSONL records"
Server-->>UI : "Updated binder + correction count"
Note over Server,DB : "exported_at remains NULL until training"
Clerk->>Server : "POST /api/engine/train"
Server->>EngineAPI : "POST /train {datasetPath}"
EngineAPI->>Trainer : "train_classifier(dataset_dir)"
Trainer->>Dataset : "build_corpus(root)"
Dataset-->>Trainer : "texts, labels, per_class, corrections"
Trainer-->>EngineAPI : "metrics + artifacts"
EngineAPI-->>Server : "training result"
Server->>DB : "Mark exported_at on pending corrections"
Server-->>Clerk : "Training summary"
Clerk->>Server : "POST /api/engine/lexicon"
Server->>EngineAPI : "POST /lexicon {datasetPath}"
EngineAPI->>Dataset : "rebuild_lexicon(root, lexicon_path)"
Dataset-->>EngineAPI : "words added"
EngineAPI-->>Server : "lexicon result"
```

**Diagram sources**
- [server.ts:1590-1691](file://server.ts#L1590-L1691)
- [server.ts:681-722](file://server.ts#L681-L722)
- [server.ts:724-747](file://server.ts#L724-L747)
- [api.py:93-113](file://engine/api.py#L93-L113)
- [train.py:22-75](file://engine/train.py#L22-L75)
- [dataset.py:54-94](file://engine/dataset.py#L54-L94)
- [dataset.py:97-136](file://engine/dataset.py#L97-L136)

## Detailed Component Analysis

### Correction Capture and Validation
- Allowed fields are mapped to binder columns; unknown fields are rejected.
- Values are trimmed and length-limited; empty corrected values are ignored.
- If the corrected value equals the current engine value, no correction is recorded.
- A transaction inserts one row per accepted field into `field_corrections` and updates the binder columns atomically.
- The same request appends JSONL records to `dataset/corrections.jsonl` so the engine sees the signal immediately.

```mermaid
flowchart TD
Start(["Receive PATCH /api/binders/:id/correction"]) --> Validate["Validate payload<br/>fields, lengths, operatorName"]
Validate --> MapFields["Map field -> binder column"]
MapFields --> CheckChanged{"correctedValue != engineValue?"}
CheckChanged --> |No| Skip["Skip this field"]
CheckChanged --> |Yes| InsertCorrection["INSERT INTO field_corrections"]
InsertCorrection --> UpdateBinder["UPDATE binders SET corrected fields"]
UpdateBinder --> ExportJSONL["Append JSONL record"]
ExportJSONL --> Respond["Return updated binder + correction count"]
Skip --> Respond
```

**Diagram sources**
- [server.ts:1590-1691](file://server.ts#L1590-L1691)

**Section sources**
- [server.ts:1590-1691](file://server.ts#L1590-L1691)

### Database Schema for Corrections
The schema stores each correction with provenance and export tracking.

```mermaid
erDiagram
FIELD_CORRECTIONS {
integer id PK
text created_at
integer binder_id FK
integer engine_run_id FK
text document_type
text field
text engine_value
text corrected_value
text raw_text
text operator_name
text exported_at
}
BINDERS {
integer id PK
text title
text unit_code
text series_code
text date_coverage
text volume_info
text document_type
text ocr_raw_text
}
ENGINE_RUNS {
integer id PK
text raw_text
}
FIELD_CORRECTIONS ||--o{ BINDERS : "references"
FIELD_CORRECTIONS ||--o{ ENGINE_RUNS : "references"
```

**Diagram sources**
- [004-field-corrections.ts:12-31](file://migrations/004-field-corrections.ts#L12-L31)

**Section sources**
- [004-field-corrections.ts:12-31](file://migrations/004-field-corrections.ts#L12-L31)

### Corpus Assembly and Training Data Rules
- The corpus merges folder transcripts and `corrections.jsonl`.
- Records without a usable transcript or with an unknown document type are excluded from training texts but still counted.
- Minimum transcript length prevents noise from entering the classifier.
- The resulting corpus includes per-class counts and total correction counts for reporting.

```mermaid
flowchart TD
LoadCorrections["Load corrections.jsonl"] --> FilterValid{"documentType valid AND transcript >= MIN chars?"}
FilterValid --> |No| CountOnly["Increment correction counter only"]
FilterValid --> |Yes| AddToCorpus["Add transcript with label"]
AddToCorpus --> BuildPerClass["Update per_class counts"]
CountOnly --> BuildPerClass
BuildPerClass --> ReturnCorpus["Return Corpus(texts, labels, per_class, corrections)"]
```

**Diagram sources**
- [dataset.py:54-94](file://engine/dataset.py#L54-L94)

**Section sources**
- [dataset.py:54-94](file://engine/dataset.py#L54-L94)
- [test_dataset.py:33-82](file://engine/tests/test_dataset.py#L33-L82)

### Classifier Training Pipeline
- The trainer loads the assembled corpus and requires at least two classes.
- It vectorizes character n-grams, splits into train/test, fits a linear SVM, reports validation metrics, then refits on all data.
- Artifacts (model and vectorizer) are written to the engine models directory.
- The response includes documents, classes, per-class counts, correction count, and validation metrics.

```mermaid
flowchart TD
Start(["train_classifier(dataset_dir)"]) --> LoadCorpus["build_corpus(root)"]
LoadCorpus --> CheckClasses{">= 2 classes?"}
CheckClasses --> |No| Error["Raise ValueError"]
CheckClasses --> |Yes| Vectorize["TfidfVectorizer(char_wb, 3-5)"]
Vectorize --> Split["train_test_split(0.25)"]
Split --> FitEval["Fit LinearSVC + evaluate test set"]
FitEval --> Refit["Refit on full features"]
Refit --> SaveArtifacts["Write model + vectorizer"]
SaveArtifacts --> Report["Return metrics + artifacts"]
```

**Diagram sources**
- [train.py:22-75](file://engine/train.py#L22-L75)

**Section sources**
- [train.py:22-75](file://engine/train.py#L22-L75)

### Lexicon Rebuild from Corrected Values
- Words are extracted from corrected values only, not transcripts, to avoid teaching the segmenter mistakes.
- Word length is constrained, duplicates are avoided, and the lexicon is written atomically.
- The engine clears its lexicon cache so the next read uses the updated vocabulary.

```mermaid
flowchart TD
Start(["rebuild_lexicon(root, lexicon_path)"]) --> LoadExisting["Load existing lexicon words"]
LoadExisting --> IterateCorrections["Iterate corrections.jsonl"]
IterateCorrections --> ExtractWords["Extract words from correctedValue"]
ExtractWords --> FilterWords{"Length in range AND new?"}
FilterWords --> |Yes| AddSet["Add to word set"]
FilterWords --> |No| NextRecord["Next record"]
AddSet --> WriteLexicon["Write versioned lexicon JSON"]
WriteLexicon --> ClearCache["Clear normalize.load_lexicon cache"]
ClearCache --> ReturnStats["Return words, added, previousWords"]
```

**Diagram sources**
- [dataset.py:97-136](file://engine/dataset.py#L97-L136)

**Section sources**
- [dataset.py:97-136](file://engine/dataset.py#L97-L136)

### Confidence and Review Workflow
- Confidence is capped at medium until calibrated; review reasons explain low-confidence or missing fields.
- The review panel shows engine lines, scores, and evidence mapping so clerks can understand why a field needs attention.
- Clerks edit fields and submit corrections, which feed the learning loop described above.

```mermaid
flowchart TD
Read["Engine returns extraction + reviewReasons"] --> Display["ReviewLinePanel shows lines, boxes, reasons"]
Display --> Edit["Clerk edits field(s)"]
Edit --> Submit["Submit corrections"]
Submit --> Learn["Persist correction + export JSONL"]
Learn --> Improve["Train classifier / rebuild lexicon"]
Improve --> BetterReads["Improved segmentation and classification"]
```

**Diagram sources**
- [confidence.py:1-40](file://engine/confidence.py#L1-L40)
- [ReviewLinePanel.tsx:1-308](file://src/components/ReviewLinePanel.tsx#L1-L308)

**Section sources**
- [confidence.py:1-40](file://engine/confidence.py#L1-L40)
- [ReviewLinePanel.tsx:1-308](file://src/components/ReviewLinePanel.tsx#L1-L308)

## Dependency Analysis
- The server depends on the SQLite schema and the shared dataset directory to persist and export corrections.
- The engine’s dataset module depends on the same JSONL file to assemble training data and rebuild the lexicon.
- The training endpoint proxies to the engine, which calls the trainer and dataset builder.
- The lexicon endpoint also proxies to the engine and triggers vocabulary rebuild.

```mermaid
graph LR
Server["server.ts"] --> DB["SQLite field_corrections"]
Server --> JSONL["dataset/corrections.jsonl"]
Server --> EngineAPI["engine/api.py"]
EngineAPI --> Trainer["engine/train.py"]
Trainer --> Dataset["engine/dataset.py"]
EngineAPI --> Dataset
```

**Diagram sources**
- [server.ts:681-722](file://server.ts#L681-L722)
- [server.ts:724-747](file://server.ts#L724-L747)
- [api.py:93-113](file://engine/api.py#L93-L113)
- [train.py:22-75](file://engine/train.py#L22-L75)
- [dataset.py:54-94](file://engine/dataset.py#L54-L94)

**Section sources**
- [server.ts:681-722](file://server.ts#L681-L722)
- [server.ts:724-747](file://server.ts#L724-L747)
- [api.py:93-113](file://engine/api.py#L93-L113)
- [train.py:22-75](file://engine/train.py#L22-L75)
- [dataset.py:54-94](file://engine/dataset.py#L54-L94)

## Performance Considerations
- Corrections are appended to a single JSONL file; large batches increase file size and I/O. Keep batch sizes reasonable and rely on the 1-to-10 limit enforced by the server.
- Corpus assembly scans the dataset directory and parses JSONL line-by-line; it tolerates torn lines and skips invalid entries, making it robust under concurrent writes.
- Training performs a holdout evaluation before refitting; ensure sufficient samples per class to avoid degenerate splits.
- Lexicon rebuild is lightweight but writes a new file; clear the in-memory cache afterward to avoid stale reads.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
- No corrections appear in training:
  - Ensure the correction has a non-empty corrected value different from the engine value.
  - Ensure the document type is not UNKNOWN and the transcript meets the minimum length.
  - Verify `corrections.jsonl` exists and contains valid JSON lines.
- Pending corrections never drop after training:
  - Confirm `/api/engine/train` succeeded and the server marked `exported_at` on pending rows.
- Lexicon not improving segmentation:
  - Confirm `/api/engine/lexicon` succeeded and the lexicon path matches the engine configuration.
  - Check that corrected values contain words within the allowed length range.

**Section sources**
- [server.ts:1590-1691](file://server.ts#L1590-L1691)
- [server.ts:681-722](file://server.ts#L681-L722)
- [dataset.py:54-94](file://engine/dataset.py#L54-L94)
- [dataset.py:97-136](file://engine/dataset.py#L97-L136)

## Conclusion
The field corrections system converts clerk overrides into durable, auditable records and immediate training signals. By exporting corrections to a shared JSONL file, the system keeps the database and the learning pipeline synchronized. The classifier learns from corrected transcripts, while the lexicon learns from corrected values, creating two complementary feedback loops that steadily improve both document-type classification and text segmentation accuracy.

[No sources needed since this section summarizes without analyzing specific files]