# Dataset Management and Corpus Assembly

<cite>
**Referenced Files in This Document**
- [dataset.py](file://engine/dataset.py)
- [lexicon.json](file://engine/lexicon.json)
- [train.py](file://engine/train.py)
- [normalize.py](file://engine/normalize.py)
- [classify.py](file://engine/classify.py)
- [api.py](file://engine/api.py)
- [test_dataset.py](file://engine/tests/test_dataset.py)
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
This document explains how the system manages datasets, assembles training corpora, validates inputs, and maintains a vocabulary lexicon for re-spacing OCR output. It covers:
- The folder-per-type corpus structure under dataset/
- Text transcript organization and validation rules
- Label mapping mechanisms and per-class statistics
- The build_corpus function and corpus validation
- The lexicon.json structure for vocabulary expansion and keyword matching
- Guidelines for maintaining dataset quality, adding new document types, and managing training data versions
- Error handling and performance considerations for large corpora

## Project Structure
The dataset management logic lives primarily in engine/dataset.py, with supporting modules for normalization, classification, training, and API exposure. The dataset directory uses one subfolder per document type, where each .txt file is a text transcript of a cover. Corrections are appended to corrections.jsonl by the API when clerks disagree with field values.

```mermaid
graph TB
A["dataset/<TYPE>/<cover>.txt"] --> B["build_corpus()"]
C["corrections.jsonl"] --> B
B --> D["Corpus(texts, labels, per_class)"]
D --> E["train_classifier()"]
F["lexicon.json"] --> G["rebuild_lexicon()"]
G --> H["normalize.respace_*()"]
I["classify.rules + keywords"] --> J["classify()"]
```

**Diagram sources**
- [dataset.py:73-94](file://engine/dataset.py#L73-L94)
- [train.py:22-75](file://engine/train.py#L22-L75)
- [normalize.py:120-163](file://engine/normalize.py#L120-L163)
- [classify.py:30-97](file://engine/classify.py#L30-L97)

**Section sources**
- [dataset.py:1-18](file://engine/dataset.py#L1-L18)
- [api.py:104-126](file://engine/api.py#L104-L126)

## Core Components
- Corpus dataclass: holds texts, labels, per-class counts, correction count, and root path; provides add() and classes property.
- load_corrections(): reads corrections.jsonl robustly, skipping malformed lines.
- build_corpus(root): merges folder transcripts and valid corrections into a Corpus.
- rebuild_lexicon(root, lexicon_path): merges clerk-corrected words into lexicon.json and clears normalize cache.
- train_classifier(dataset_dir): builds features, trains LinearSVC, writes artifacts, returns stats including perClass and validation metrics.
- normalize.lexicon loading and respace functions: segment de-spaced runs using lexicon words.
- classify.rules and custom keywords: map recognized text to document types.

**Section sources**
- [dataset.py:34-51](file://engine/dataset.py#L34-L51)
- [dataset.py:54-94](file://engine/dataset.py#L54-L94)
- [dataset.py:97-137](file://engine/dataset.py#L97-L137)
- [train.py:22-75](file://engine/train.py#L22-L75)
- [normalize.py:62-69](file://engine/normalize.py#L62-L69)
- [normalize.py:120-163](file://engine/normalize.py#L120-L163)
- [classify.py:30-97](file://engine/classify.py#L30-L97)

## Architecture Overview
The learning loop has two feedback paths:
- Folder corpus: one directory per document type, one .txt per cover.
- Corrections export: corrections.jsonl appended by the API on clerk disagreement.

Corrections also feed vocabulary expansion via rebuild_lexicon(), which updates lexicon.json used by normalize.respace_*(). Training consumes the assembled corpus and produces model artifacts that classify.py can optionally use as a fallback.

```mermaid
sequenceDiagram
participant Clerk as "Clerk"
participant API as "API /engine/api.py"
participant DS as "engine/dataset.py"
participant NL as "engine/normalize.py"
participant TR as "engine/train.py"
participant CL as "engine/classify.py"
Clerk->>API : Submit correction (field value)
API->>DS : Append to corrections.jsonl
Clerk->>API : POST /lexicon
API->>DS : rebuild_lexicon(root, LEXICON_PATH)
DS->>NL : load_lexicon() (cached)
DS->>NL : clear cache after write
Clerk->>TR : Train classifier
TR->>DS : build_corpus(root)
DS-->>TR : Corpus(texts, labels, per_class, corrections)
TR->>CL : Write artifacts (classifier.pkl, vectorizer.pkl)
CL->>CL : Optional fallback using artifacts
```

**Diagram sources**
- [api.py:104-126](file://engine/api.py#L104-L126)
- [dataset.py:73-137](file://engine/dataset.py#L73-L137)
- [train.py:22-75](file://engine/train.py#L22-L75)
- [classify.py:158-200](file://engine/classify.py#L158-L200)

## Detailed Component Analysis

### Folder-per-Type Corpus Structure
- Each document type is a top-level directory under dataset/.
- Each cover is a .txt file inside its type directory.
- build_corpus() iterates directories and files in sorted order, strips content, and skips documents shorter than MIN_DOCUMENT_CHARS.
- Labels are derived from folder names.

Validation rules applied during assembly:
- Minimum transcript length enforced (MIN_DOCUMENT_CHARS).
- Unknown or empty labels excluded from training rows.
- Malformed JSON lines in corrections.jsonl are skipped gracefully.

Per-class statistics:
- Corpus.per_class tracks counts per label.
- train_classifier() reports perClass in its return payload.

Guidelines:
- Keep at least two distinct document-type folders with sufficient transcripts to satisfy training requirements.
- Ensure transcripts meet minimum length and contain meaningful content.

**Section sources**
- [dataset.py:27-31](file://engine/dataset.py#L27-L31)
- [dataset.py:73-94](file://engine/dataset.py#L73-L94)
- [train.py:37-40](file://engine/train.py#L37-L40)
- [train.py:64-75](file://engine/train.py#L64-L75)

### Label Mapping Mechanisms
Built-in types are defined in classify.DOCUMENT_TYPES and matched by regex rules against both spaced and squashed views. Custom types are matched by detectionKeywords configured in schema. If no rule or keyword matches, the system falls back to an optional trained classifier if artifacts exist and pass decision thresholds.

Keyword matching behavior:
- Word-boundary search on spaced view.
- Squashed view fallback for condensed all-caps runs.
- Conflicting multiple custom matches result in UNKNOWN.

Fallback gating:
- Requires both positive score and sufficient margin.
- Confidence is logistic of margin and not calibrated probability.

**Section sources**
- [classify.py:30-97](file://engine/classify.py#L30-L97)
- [classify.py:100-131](file://engine/classify.py#L100-L131)
- [classify.py:134-155](file://engine/classify.py#L134-L155)
- [classify.py:158-200](file://engine/classify.py#L158-L200)

### Lexicon.json Structure and Vocabulary Expansion
Structure:
- version: integer indicating schema version.
- words: sorted list of uppercase tokens used for re-spacing segmentation.
- note: descriptive metadata about origin and purpose.

Expansion process:
- rebuild_lexicon() loads existing lexicon, scans correctedValue fields from corrections.jsonl, extracts candidate words within length bounds, merges them, sorts, and writes back.
- normalize.load_lexicon() caches the loaded set; cache is cleared after write.

Re-spacing patterns:
- normalize.respace_token() segments a single token using dynamic programming over known words, preferring longer pieces.
- normalize.respace_value() applies segmentation across all capital runs while preserving separators.
- marker_present() supports stamp markers even in de-spaced text.

Keyword matching integration:
- classify._custom_matches() uses detectionKeywords from schema to match custom types.
- Rules in classify._RULES and _SQUASHED_RULES provide built-in mappings.

**Section sources**
- [lexicon.json:1-146](file://engine/lexicon.json#L1-L146)
- [dataset.py:97-137](file://engine/dataset.py#L97-L137)
- [normalize.py:62-69](file://engine/normalize.py#L62-L69)
- [normalize.py:72-86](file://engine/normalize.py#L72-L86)
- [normalize.py:89-117](file://engine/normalize.py#L89-L117)
- [normalize.py:120-163](file://engine/normalize.py#L120-L163)
- [classify.py:134-155](file://engine/classify.py#L134-L155)

### build_corpus Function and Corpus Validation
Functionality:
- Scans dataset root for type directories and .txt files.
- Reads each transcript, strips whitespace, enforces minimum length.
- Loads corrections.jsonl, increments correction counter, filters out unknown or short transcripts, adds valid ones to corpus.

Validation and error handling:
- Skips non-dict records and malformed JSON lines.
- Excludes labels equal to "UNKNOWN".
- Enforces MIN_DOCUMENT_CHARS threshold for transcripts.

Per-class statistics:
- Corpus.per_class updated on each add().
- train_classifier() includes perClass in returned metrics.

Training constraints:
- Requires at least two distinct labels; otherwise raises ValueError.

**Section sources**
- [dataset.py:54-94](file://engine/dataset.py#L54-L94)
- [train.py:37-40](file://engine/train.py#L37-L40)
- [train.py:64-75](file://engine/train.py#L64-L75)

### Per-Class Statistics Calculation
- Corpus.add() increments per_class[label] for each added transcript.
- Corpus.classes returns sorted unique labels.
- train_classifier() aggregates per_class into the return payload and uses min(per_class.values()) to decide stratification for train/test split.

**Section sources**
- [dataset.py:44-51](file://engine/dataset.py#L44-L51)
- [train.py:42-49](file://engine/train.py#L42-L49)
- [train.py:64-75](file://engine/train.py#L64-L75)

### API Integration and Lexicon Endpoint
- POST /lexicon triggers rebuild_lexicon() using dataset directory resolution.
- Dataset directory resolution prioritizes payload.datasetPath, then ENGINE_DATASET_DIR env var, then default dataset path.
- Errors writing lexicon raise HTTP 500 with detail.

**Section sources**
- [api.py:104-126](file://engine/api.py#L104-L126)

### Tests and Behavioral Guarantees
- Merges folder corpus with corrections.
- Ignores malformed JSON lines.
- Excludes corrections without transcripts.
- Keeps UNKNOWN types out of classifier.
- Verifies lexicon rebuild adds new words and preserves existing vocabulary.
- Demonstrates re-spacing improvement after lexicon update.

**Section sources**
- [test_dataset.py:33-48](file://engine/tests/test_dataset.py#L33-L48)
- [test_dataset.py:51-67](file://engine/tests/test_dataset.py#L51-L67)
- [test_dataset.py:70-78](file://engine/tests/test_dataset.py#L70-L78)
- [test_dataset.py:81-95](file://engine/tests/test_dataset.py#L81-L95)
- [test_dataset.py:98-122](file://engine/tests/test_dataset.py#L98-L122)

## Dependency Analysis
Key dependencies and relationships:
- train.py depends on dataset.build_corpus and classify model paths.
- dataset.rebuild_lexicon depends on normalize.load_lexicon and clears its cache.
- classify.py uses normalize.squash for squashed view matching and optional model artifacts.
- api.py exposes lexicon endpoint and resolves dataset directory.

```mermaid
graph LR
TR["train.py"] --> DS["dataset.py"]
DS --> NL["normalize.py"]
CL["classify.py"] --> NL
CL --> TR
API["api.py"] --> DS
API --> NL
```

**Diagram sources**
- [train.py:18-19](file://engine/train.py#L18-L19)
- [dataset.py:97-137](file://engine/dataset.py#L97-L137)
- [classify.py:27-28](file://engine/classify.py#L27-L28)
- [api.py:104-126](file://engine/api.py#L104-L126)

**Section sources**
- [train.py:18-19](file://engine/train.py#L18-L19)
- [dataset.py:97-137](file://engine/dataset.py#L97-L137)
- [classify.py:27-28](file://engine/classify.py#L27-L28)
- [api.py:104-126](file://engine/api.py#L104-L126)

## Performance Considerations
- Transcript filtering: MIN_DOCUMENT_CHARS avoids tiny samples that add noise.
- Corrections parsing: line-by-line JSON parsing with errors="replace" and try/except prevents corruption from partial writes.
- Lexicon caching: normalize.load_lexicon() uses lru_cache(maxsize=1) to avoid repeated disk reads; cache is cleared after rebuild.
- Re-spacing complexity: dynamic programming segmentation prefers longer words; MAX_WORD_LENGTH bounds search window.
- Training: char_wb ngram range (3,5), min_df=2, and stratified split when possible; refit on full data after validation scoring.
- Image preprocessing: max dimension capped to bound memory usage; contrast enhancement improves OCR accuracy.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- Missing dataset directory: train_classifier raises ValueError; ensure dataset_dir exists and contains at least two type folders with transcripts.
- Insufficient labels: training requires at least two distinct labels; add more types or transcripts.
- Malformed corrections.jsonl: load_corrections skips bad lines; verify JSON integrity and encoding.
- Unknown types excluded: labels equal to "UNKNOWN" are filtered; correct documentType in corrections.
- Lexicon write failures: API returns HTTP 500; check filesystem permissions and LEXICON_PATH configuration.
- Re-spacing uncertainty: unsegmentable runs return uncertain flag; expand lexicon via rebuild_lexicon to improve segmentation.

**Section sources**
- [train.py:28-40](file://engine/train.py#L28-L40)
- [dataset.py:54-94](file://engine/dataset.py#L54-L94)
- [api.py:104-113](file://engine/api.py#L104-L113)
- [normalize.py:120-163](file://engine/normalize.py#L120-L163)

## Conclusion
The dataset management system combines a structured folder corpus with operator corrections to assemble training data, maintain a vocabulary lexicon, and support robust classification. Validation rules ensure data quality, while per-class statistics and validation metrics guide model improvements. Following the guidelines here will help maintain high-quality datasets, integrate new document types safely, and manage training data versions effectively.

[No sources needed since this section summarizes without analyzing specific files]

## Appendices

### Guidelines for Maintaining Dataset Quality
- Keep transcripts above MIN_DOCUMENT_CHARS and semantically meaningful.
- Avoid UNKNOWN labels in corrections; ensure accurate documentType.
- Regularly run rebuild_lexicon() to incorporate clerk-corrected vocabulary.
- Maintain at least two document-type folders with sufficient samples for training.
- Validate corrections.jsonl integrity to prevent parse errors.

**Section sources**
- [dataset.py:27-31](file://engine/dataset.py#L27-L31)
- [dataset.py:86-94](file://engine/dataset.py#L86-L94)
- [dataset.py:97-137](file://engine/dataset.py#L97-L137)
- [train.py:37-40](file://engine/train.py#L37-L40)

### Adding New Document Types
- Create a new directory under dataset/ named after the document type.
- Add .txt transcripts meeting minimum length requirements.
- Optionally add detectionKeywords in schema for custom matching.
- Update built-in rules only if necessary; prefer schema-based keywords for custom types.

**Section sources**
- [dataset.py:78-84](file://engine/dataset.py#L78-L84)
- [classify.py:134-155](file://engine/classify.py#L134-L155)

### Managing Training Data Versions
- Use datasetPath parameter or ENGINE_DATASET_DIR environment variable to isolate versions.
- After rebuilding lexicon, commit changes to lexicon.json and corrections.jsonl as part of version control.
- Track perClass and validation metrics returned by train_classifier() to monitor dataset evolution.

**Section sources**
- [api.py:116-126](file://engine/api.py#L116-L126)
- [train.py:64-75](file://engine/train.py#L64-L75)