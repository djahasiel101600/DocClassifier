# Field Extraction Engine

<cite>
**Referenced Files in This Document**
- [extract.py](file://engine/extract.py)
- [classify.py](file://engine/classify.py)
- [pipeline.py](file://engine/pipeline.py)
- [schema.py](file://engine/schema.py)
- [normalize.py](file://engine/normalize.py)
- [lineset.py](file://engine/lineset.py)
- [confidence.py](file://engine/confidence.py)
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
This document explains the deterministic field extraction engine that turns OCR line data into five core fields per document: title, unitCode, seriesCode, dateCoverage, and volumeInfo. It covers regex pattern matching, the FIELD_NAMES definition, how extraction differs by document type, the read_fields workflow, evidence collection, validation against expected formats, custom field definitions, metadata handling, and troubleshooting accuracy issues.

## Project Structure
The extraction logic lives under the engine package. The pipeline orchestrates preprocessing, OCR reading, classification, extraction, confidence assessment, and schema validation.

```mermaid
graph TB
A["pipeline.py<br/>process_image / build_result"] --> B["classify.py<br/>classify()"]
A --> C["extract.py<br/>read_fields()"]
C --> D["normalize.py<br/>fold_digits / respace_value / marker_present"]
C --> E["lineset.py<br/>LineSet views"]
A --> F["confidence.py<br/>assess()"]
A --> G["schema.py<br/>DocumentResult"]
```

**Diagram sources**
- [pipeline.py:62-164](file://engine/pipeline.py#L62-L164)
- [classify.py:100-131](file://engine/classify.py#L100-L131)
- [extract.py:141-163](file://engine/extract.py#L141-L163)
- [normalize.py:45-163](file://engine/normalize.py#L45-L163)
- [lineset.py:59-129](file://engine/lineset.py#L59-L129)
- [confidence.py:38-104](file://engine/confidence.py#L38-L104)
- [schema.py:40-72](file://engine/schema.py#L40-L72)

**Section sources**
- [pipeline.py:1-164](file://engine/pipeline.py#L1-L164)
- [extract.py:1-449](file://engine/extract.py#L1-L449)
- [classify.py:1-222](file://engine/classify.py#L1-L222)
- [normalize.py:1-163](file://engine/normalize.py#L1-L163)
- [lineset.py:1-200](file://engine/lineset.py#L1-L200)
- [confidence.py:1-164](file://engine/confidence.py#L1-L164)
- [schema.py:1-72](file://engine/schema.py#L1-L72)

## Core Components
- FIELD_NAMES defines the five core fields extracted from every cover.
- read_fields is the main entry point for extraction; it coordinates per-field readers and volume/stamp assembly.
- Regex patterns define label/value detection, date parsing, fund codes, file indicators, and volume details.
- Geometry-aware helpers extract values adjacent to labels using line boxes instead of fragile regex boundaries.
- Normalization provides digit folding, squashed text view, re-spacing via lexicon, and stamp marker detection.
- Confidence assesses each field’s reliability and produces review reasons.
- Pipeline ties classification, extraction, assessment, and schema validation together.

Key responsibilities:
- Classification determines document_type and returns supporting line ids.
- Extraction populates core fields and records evidence.
- Confidence assigns per-field scores and overall confidence.
- Schema enforces output contract and metadata keys.

**Section sources**
- [extract.py:32-163](file://engine/extract.py#L32-L163)
- [classify.py:30-131](file://engine/classify.py#L30-L131)
- [normalize.py:45-163](file://engine/normalize.py#L45-L163)
- [lineset.py:59-129](file://engine/lineset.py#L59-L129)
- [confidence.py:21-104](file://engine/confidence.py#L21-L104)
- [pipeline.py:88-164](file://engine/pipeline.py#L88-L164)
- [schema.py:40-72](file://engine/schema.py#L40-L72)

## Architecture Overview
The extraction engine follows a fixed pipeline: preprocess → OCR read → classify → extract → assess → validate.

```mermaid
sequenceDiagram
participant Client as "Caller"
participant Pipeline as "pipeline.build_result"
participant Classify as "classify.classify"
participant Extract as "extract.read_fields"
participant Normalize as "normalize.*"
participant Confidence as "confidence.assess"
participant Schema as "schema.DocumentResult"
Client->>Pipeline : process_image(image_bytes, schemas)
Pipeline->>Classify : classify(lineset, schemas)
Classify-->>Pipeline : Classification(document_type, confidence, line_ids)
Pipeline->>Extract : read_fields(lineset, document_type)
Extract->>Normalize : fold_digits / respace_value / marker_present
Extract-->>Pipeline : Extraction(fields, evidence, uncertain_spacing)
Pipeline->>Confidence : assess(extraction, lineset, document_type, type_line_ids)
Confidence-->>Pipeline : Assessment(confidence, reasons, field_scores)
Pipeline->>Schema : model_validate(payload)
Schema-->>Client : DocumentResult (validated)
```

**Diagram sources**
- [pipeline.py:88-164](file://engine/pipeline.py#L88-L164)
- [classify.py:100-131](file://engine/classify.py#L100-L131)
- [extract.py:141-163](file://engine/extract.py#L141-L163)
- [normalize.py:45-163](file://engine/normalize.py#L45-L163)
- [confidence.py:38-104](file://engine/confidence.py#L38-L104)
- [schema.py:40-72](file://engine/schema.py#L40-L72)

## Detailed Component Analysis

### Field Names and Output Contract
- FIELD_NAMES enumerates the five core fields: title, unitCode, seriesCode, dateCoverage, volumeInfo.
- DocumentResult declares these same fields plus routing, classification, metadata, and evidence structures. Extra fields are forbidden to fail loudly if any computed value is not declared.

Practical implications:
- Every new core field must be added to both FIELD_NAMES and DocumentResult before use.
- Metadata keys come from the matched schema and are always initialized to empty strings.

**Section sources**
- [extract.py:32-32](file://engine/extract.py#L32-L32)
- [schema.py:40-72](file://engine/schema.py#L40-L72)
- [pipeline.py:115-164](file://engine/pipeline.py#L115-L164)

### Regex Pattern Matching for Field Extraction
Patterns are organized by purpose:
- Date patterns: month names with optional day ranges and years; also handle dense fused digits like “JANUARY1631 2026”.
- Fund/series patterns: closed set of fund codes with glyph confusion tolerance.
- File indicator pattern: captures FILE values while stopping at known markers.
- Volume detail pattern: matches single volume or multi-part volume descriptions.
- Unit stamps: office stamps such as SDN and ASDI.
- Project name and heading patterns: labeled and heading-based project titles.

Examples of patterns and their roles:
- Date range capture and validation ensure start/end days are valid calendar days and ordered.
- Fund normalization repairs common OCR confusions before canonical lookup.
- File indicator stops at specific keywords to avoid capturing trailing noise.
- Volume info composes parts from file, BND, check range, COA/copy/original markers, and volume detail.

**Section sources**
- [extract.py:34-127](file://engine/extract.py#L34-L127)
- [extract.py:169-232](file://engine/extract.py#L169-L232)
- [extract.py:234-337](file://engine/extract.py#L234-L337)
- [extract.py:343-399](file://engine/extract.py#L343-L399)

### Per-Document-Type Extraction Rules
Extraction behavior depends on document_type:
- Canonical titles are assigned directly for known types.
- Construction projects have special rules:
  - Series code may come from CONTRACT NO label or geometry-adjacent value.
  - Title may come from PROJECT NAME label, adjacent value, or heading ending in PROJECT.
- Other types rely on fund codes, unit stamps, dates, and volume markers.

Relationship between classification and extraction:
- classify returns document_type and supporting line ids.
- read_fields uses document_type to choose rule branches and populate fields accordingly.

**Section sources**
- [classify.py:30-131](file://engine/classify.py#L30-L131)
- [extract.py:105-127](file://engine/extract.py#L105-L127)
- [extract.py:234-317](file://engine/extract.py#L234-L317)

### The read_fields Function
read_fields orchestrates extraction:
- Folds digits in spaced text.
- Loads lexicon for re-spacing.
- Calls per-field readers: date, series, unit, title.
- Computes volume_info and bnd_id.
- Records evidence for each populated field.
- Flags low-confidence lines by scanning evidence line ids.

```mermaid
flowchart TD
Start(["read_fields"]) --> Fold["Fold digits in spaced text"]
Fold --> Lexicon["Load lexicon"]
Lexicon --> Date["_read_date"]
Date --> Series["_read_series"]
Series --> Unit["_read_unit"]
Unit --> Title["_read_title"]
Title --> Volume["_volume_info"]
Volume --> RecordEvidence["Record evidence for volumeInfo"]
RecordEvidence --> ScanScores["Scan evidence line scores"]
ScanScores --> End(["Return Extraction"])
```

**Diagram sources**
- [extract.py:141-163](file://engine/extract.py#L141-L163)

**Section sources**
- [extract.py:141-163](file://engine/extract.py#L141-L163)

### Field Evidence Collection
Evidence tracks where each field came from:
- Each reader calls record(field_name, rule, line_ids).
- Evidence includes lineIds and rule identifier.
- For title without explicit evidence, type_line_ids are used when available.
- Evidence is included in the response under fieldEvidence.

Validation of evidence:
- Confidence scoring uses line scores associated with evidence line ids.
- Heuristic rules (project_label, contract_label, stamp_markers) downgrade confidence.
- Uncertain spacing flags lower field scores.

**Section sources**
- [extract.py:130-138](file://engine/extract.py#L130-L138)
- [extract.py:158-163](file://engine/extract.py#L158-L163)
- [confidence.py:75-104](file://engine/confidence.py#L75-L104)
- [pipeline.py:127-128](file://engine/pipeline.py#L127-L128)

### Validation Against Expected Formats
Normalization and validation steps:
- Digit folding repairs zero/letter confusions inside digit runs.
- Squashed view enables matching condensed all-caps transcripts.
- Re-spacing uses a lexicon to recover word gaps; uncertain results are flagged.
- Fund codes are normalized and mapped to canonical forms.
- Date validation ensures valid day ranges and ordering.
- File indicator validation restricts allowed characters and length.
- Volume info deduplicates parts and preserves order.

```mermaid
flowchart TD
Input["OCR Text"] --> FoldDigits["fold_digits"]
FoldDigits --> Squash["squash for code-shaped rules"]
Squash --> Patterns["Regex patterns"]
Patterns --> ValidateDates{"Date valid?"}
ValidateDates --> |Yes| NormalizeFund["Normalize fund code"]
ValidateDates --> |No| Skip["Skip or fallback"]
NormalizeFund --> Respace["respace_value"]
Respace --> FlagUncertain{"Certain?"}
FlagUncertain --> |No| MarkUncertain["Mark uncertain_spacing"]
FlagUncertain --> |Yes| Keep["Keep value"]
MarkUncertain --> Keep
Keep --> Assemble["Assemble volumeInfo"]
Assemble --> Output["Extraction.fields + evidence"]
```

**Diagram sources**
- [normalize.py:45-163](file://engine/normalize.py#L45-L163)
- [extract.py:169-232](file://engine/extract.py#L169-L232)
- [extract.py:234-337](file://engine/extract.py#L234-L337)
- [extract.py:343-399](file://engine/extract.py#L343-L399)

**Section sources**
- [normalize.py:45-163](file://engine/normalize.py#L45-L163)
- [extract.py:169-232](file://engine/extract.py#L169-L232)
- [extract.py:234-337](file://engine/extract.py#L234-L337)
- [extract.py:343-399](file://engine/extract.py#L343-L399)

### Custom Field Definitions and Metadata Handling
- Custom document types can be configured with detectionKeywords.
- Metadata fields are defined per schema and always initialized to empty strings.
- The pipeline sets metadata and metadataSchema based on the matched schema.
- No model writes guesses into metadata; it remains empty until manually corrected.

Metadata vs core fields:
- Core fields are extracted deterministically and validated against DocumentResult.
- Metadata keys are derived from schema and remain empty by default.

**Section sources**
- [classify.py:134-155](file://engine/classify.py#L134-L155)
- [pipeline.py:100-164](file://engine/pipeline.py#L100-L164)
- [schema.py:63-64](file://engine/schema.py#L63-L64)

### Geometry-Aided Label Adjacency
For labels whose values appear after a colon or on the next line:
- label_adjacent_value searches for a squashed needle in line text.
- If a colon exists, the tail after the colon is cleaned and returned.
- Otherwise, up to three following lines are checked for a non-label value.
- This avoids brittle regex over concatenated blobs.

**Section sources**
- [extract.py:405-448](file://engine/extract.py#L405-L448)

## Dependency Analysis
High-level dependencies:
- pipeline imports classify, extract, confidence, lineset, schema.
- extract depends on normalize and lineset.
- confidence depends on extract and lineset.
- classify depends on lineset and normalize.

```mermaid
graph LR
Pipeline["pipeline.py"] --> Classify["classify.py"]
Pipeline --> Extract["extract.py"]
Pipeline --> Confidence["confidence.py"]
Pipeline --> Schema["schema.py"]
Extract --> Normalize["normalize.py"]
Extract --> LineSet["lineset.py"]
Confidence --> Extract
Confidence --> LineSet
Classify --> LineSet
Classify --> Normalize
```

**Diagram sources**
- [pipeline.py:21-27](file://engine/pipeline.py#L21-L27)
- [extract.py:22-30](file://engine/extract.py#L22-L30)
- [confidence.py:18-19](file://engine/confidence.py#L18-L19)
- [classify.py:27-28](file://engine/classify.py#L27-L28)

**Section sources**
- [pipeline.py:21-27](file://engine/pipeline.py#L21-L27)
- [extract.py:22-30](file://engine/extract.py#L22-L30)
- [confidence.py:18-19](file://engine/confidence.py#L18-L19)
- [classify.py:27-28](file://engine/classify.py#L27-L28)

## Performance Considerations
- Digit folding and squashing are linear scans over text.
- Lexicon loading is cached once per process.
- Regex searches run over spaced and squashed views; patterns are kept tight to minimize backtracking.
- Re-spacing uses dynamic programming with bounded word length to limit complexity.
- Confidence scoring aggregates line scores only for evidence-backed fields.

Optimization tips:
- Keep lexicon minimal and relevant to reduce segmentation search space.
- Avoid overly broad regex anchors; prefer precise patterns for labels and values.
- Use squashed view for code-shaped matching to avoid whitespace sensitivity.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and remedies:
- Blank or faded covers:
  - lineset.blank triggers low confidence and blank_cover reason.
  - Ensure image preprocessing and OCR quality.
- Unknown document type:
  - classify returns UNKNOWN when no rule or custom keyword matches.
  - Add detectionKeywords to the custom schema or improve OCR clarity.
- Missing required fields:
  - REQUIRED_FIELDS checks title; missing title adds field_missing:title.
  - Verify label presence and geometry adjacency for project name/contract number.
- Spacing uncertainty:
  - respace_value returns uncertain when lexicon cannot segment a run.
  - Review panel should verify title and seriesCode spacing.
- Low line scores:
  - Evidence line ids with score < 0.6 mark field as low confidence.
  - Improve OCR contrast or adjust preprocessing.
- Incomplete volume stamps:
  - _stamp_reasons detects missing COA or ORIGINAL marks.
  - Check physical stamps and OCR legibility.

Diagnostic outputs:
- fieldEvidence shows lineIds and rule identifiers.
- fieldScores indicates per-field confidence.
- reviewReasons lists human-readable explanations.

**Section sources**
- [confidence.py:49-104](file://engine/confidence.py#L49-L104)
- [confidence.py:107-164](file://engine/confidence.py#L107-L164)
- [extract.py:158-163](file://engine/extract.py#L158-L163)
- [pipeline.py:127-128](file://engine/pipeline.py#L127-L128)

## Conclusion
The field extraction engine combines deterministic regex rules, geometry-aware label adjacency, and normalization to produce reliable core fields across document types. Evidence collection and confidence assessment make extraction transparent and auditable. Custom document types and metadata are supported through schema configuration, while strict output validation prevents silent mismatches. When accuracy issues arise, review reasons, field evidence, and line scores provide clear diagnostics for targeted fixes.