# Document Classification Layer

<cite>
**Referenced Files in This Document**
- [classify.py](file://engine/classify.py)
- [confidence.py](file://engine/confidence.py)
- [lineset.py](file://engine/lineset.py)
- [extract.py](file://engine/extract.py)
- [normalize.py](file://engine/normalize.py)
- [pipeline.py](file://engine/pipeline.py)
- [schema.py](file://engine/schema.py)
- [lexicon.json](file://engine/lexicon.json)
- [test_pipeline.py](file://engine/tests/test_pipeline.py)
- [002-ocr-document-schemas.ts](file://migrations/002-ocr-document-schemas.ts)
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
This document explains the rule-based document classification layer that determines document types from OCR output. It covers:
- The classification rules engine and evaluation order
- Keyword matching strategies for both spaced and condensed (squashed) text
- Geometric analysis of text layout used by downstream extraction
- How classification confidence is calculated and how different document types are identified
- Custom classification rules via schema-defined detection keywords
- Relationship between classification results and subsequent field extraction stages

The system intentionally avoids hidden guesses: when no rule or model can confidently classify, it returns UNKNOWN and routes to review.

## Project Structure
The classification layer sits inside the Python engine and integrates with preprocessing, OCR reading, field extraction, and confidence assessment. Key files:
- Classification logic and optional model fallback: [classify.py](file://engine/classify.py)
- Confidence assessment and review reasons: [confidence.py](file://engine/confidence.py)
- Geometry-preserving line container and views: [lineset.py](file://engine/lineset.py)
- Deterministic field extraction using geometry and lexicon: [extract.py](file://engine/extract.py)
- Text normalization, digit folding, and re-spacing: [normalize.py](file://engine/normalize.py)
- Pipeline orchestration tying classification to extraction and assessment: [pipeline.py](file://engine/pipeline.py)
- Response schema contract: [schema.py](file://engine/schema.py)
- Lexicon for re-spacing de-spaced runs: [lexicon.json](file://engine/lexicon.json)
- Tests demonstrating behavior: [test_pipeline.py](file://engine/tests/test_pipeline.py)
- Schema migration defining detection keywords storage: [002-ocr-document-schemas.ts](file://migrations/002-ocr-document-schemas.ts)

```mermaid
graph TB
A["Preprocess<br/>[preprocess.py]"] --> B["OCR Read<br/>[paddle_engine.py]"]
B --> C["LineSet<br/>[lineset.py]"]
C --> D["Classify<br/>[classify.py]"]
D --> E["Extract Fields<br/>[extract.py]"]
E --> F["Assess Confidence<br/>[confidence.py]"]
F --> G["Build Result<br/>[pipeline.py]"]
G --> H["Schema Validation<br/>[schema.py]"]
```

**Diagram sources**
- [pipeline.py:62-164](file://engine/pipeline.py#L62-L164)
- [classify.py:100-131](file://engine/classify.py#L100-L131)
- [extract.py:141-163](file://engine/extract.py#L141-L163)
- [confidence.py:38-104](file://engine/confidence.py#L38-L104)
- [schema.py:40-72](file://engine/schema.py#L40-L72)

**Section sources**
- [pipeline.py:1-164](file://engine/pipeline.py#L1-L164)
- [classify.py:1-222](file://engine/classify.py#L1-L222)
- [lineset.py:1-200](file://engine/lineset.py#L1-L200)
- [extract.py:1-449](file://engine/extract.py#L1-L449)
- [normalize.py:1-163](file://engine/normalize.py#L1-L163)
- [confidence.py:1-164](file://engine/confidence.py#L1-L164)
- [schema.py:1-72](file://engine/schema.py#L1-L72)
- [lexicon.json:1-146](file://engine/lexicon.json#L1-L146)
- [test_pipeline.py:1-200](file://engine/tests/test_pipeline.py#L1-L200)
- [002-ocr-document-schemas.ts:1-33](file://migrations/002-ocr-document-schemas.ts#L1-L33)

## Core Components
- Classification rules engine: Two-pass pattern matching over spaced and squashed text, plus custom keyword matching from schemas, with an optional trained classifier fallback gated by decision score and margin thresholds.
- LineSet geometry: Preserves per-line boxes, scores, and rotation; provides spaced and squashed views and mapping back to line IDs for evidence tracking.
- Field extraction: Deterministic rules using label adjacency and geometry-aware value capture, with lexicon-based re-spacing and uncertainty flags.
- Confidence assessment: Per-field and overall confidence capped at medium until calibration; produces human-readable review reasons.

Key responsibilities:
- [classify.py](file://engine/classify.py): Rule-based classification, custom keyword matching, optional model fallback, confidence gating.
- [lineset.py](file://engine/lineset.py): Geometry container, spaced/squashed views, aggregate signals (mean score, blank detection).
- [extract.py](file://engine/extract.py): Field extraction rules, label adjacency, volume/stamp parsing, uncertain spacing tracking.
- [normalize.py](file://engine/normalize.py): Digit folding, marker presence checks, lexicon loading, token/value re-spacing.
- [confidence.py](file://engine/confidence.py): Assessment of extraction quality, review reasons, clerk-facing facts.
- [pipeline.py](file://engine/pipeline.py): Orchestrates preprocess -> read -> classify -> extract -> assess -> validate.
- [schema.py](file://engine/schema.py): Defines the response contract and required fields.

**Section sources**
- [classify.py:1-222](file://engine/classify.py#L1-L222)
- [lineset.py:1-200](file://engine/lineset.py#L1-L200)
- [extract.py:1-449](file://engine/extract.py#L1-L449)
- [normalize.py:1-163](file://engine/normalize.py#L1-L163)
- [confidence.py:1-164](file://engine/confidence.py#L1-L164)
- [pipeline.py:1-164](file://engine/pipeline.py#L1-L164)
- [schema.py:1-72](file://engine/schema.py#L1-L72)

## Architecture Overview
The pipeline enforces a fixed sequence: preprocess image, read lines with OCR, classify document type, extract fields, assess confidence, and validate against the schema. Classification uses two passes over recognized text and supports custom keywords defined in schemas. If a trained classifier exists, it only answers when its decision score and margin pass gates; otherwise, the result is marked as a model guess and routed to review.

```mermaid
sequenceDiagram
participant Client as "Client"
participant API as "Pipeline<br/>[pipeline.py]"
participant Pre as "Preprocess<br/>[preprocess.py]"
participant OCR as "Engine Read<br/>[paddle_engine.py]"
participant LS as "LineSet<br/>[lineset.py]"
participant CL as "Classify<br/>[classify.py]"
participant EX as "Extract<br/>[extract.py]"
participant CF as "Assess<br/>[confidence.py]"
participant SC as "Schema<br/>[schema.py]"
Client->>API : process_image(image_bytes, document_schemas)
API->>Pre : normalize image
Pre-->>API : BGR array
API->>OCR : read(image)
OCR-->>API : rows (text, score, box)
API->>LS : from_rows(rows)
LS-->>API : LineSet(spaced, squashed)
API->>CL : classify(lineset, document_schemas)
CL-->>API : Classification(document_type, confidence, line_ids, from_model)
API->>EX : read_fields(lineset, document_type)
EX-->>API : Extraction(fields, evidence, uncertain_spacing)
API->>CF : assess(extraction, lineset, document_type, type_line_ids, from_model)
CF-->>API : Assessment(confidence, reasons, field_scores)
API->>SC : validate payload
SC-->>API : DocumentResult
API-->>Client : DocumentResult
```

**Diagram sources**
- [pipeline.py:62-164](file://engine/pipeline.py#L62-L164)
- [classify.py:100-131](file://engine/classify.py#L100-L131)
- [extract.py:141-163](file://engine/extract.py#L141-L163)
- [confidence.py:38-104](file://engine/confidence.py#L38-L104)
- [schema.py:40-72](file://engine/schema.py#L40-L72)

## Detailed Component Analysis

### Classification Rules Engine
The classifier performs two passes:
- Spaced pass: Word-anchored regexes on the readable view.
- Squashed pass: Tight patterns on the uppercase alphanumeric-only view to handle condensed all-caps OCR output.

Built-in document types include REPORT_CHECK_ISSUED, REPORT_LIQUIDATION, REPORT_ADA, EQUIPMENT_MONTHLY, FUEL_TRIP_TICKET, and CONSTRUCTION_PROJECT. Each has corresponding spaced and squashed patterns.

Custom document types are matched by detectionKeywords configured in schemas. If multiple custom types match, the result is UNKNOWN to avoid ambiguity. If no rule matches, an optional trained classifier may provide a verdict if it clears decision score and margin gates; such results are flagged as from_model and always require review.

```mermaid
flowchart TD
Start(["classify(lineset, document_schemas)"]) --> Blank{"lineset.blank?"}
Blank --> |Yes| Unknown1["Return UNKNOWN, confidence=0.0"]
Blank --> |No| SpacedPass["Match spaced rules"]
SpacedPass --> SpacedHit{"Any spaced rule hit?"}
SpacedHit --> |Yes| ReturnSpaced["Return Classification(label, 0.99, line_ids)"]
SpacedHit --> |No| SquashedPass["Match squashed rules"]
SquashedPass --> SquashedHit{"Any squashed rule hit?"}
SquashedHit --> |Yes| ReturnSquashed["Return Classification(label, 0.97, line_ids)"]
SquashedHit --> |No| CustomMatches["_custom_matches(spaced, squashed, document_schemas)"]
CustomMatches --> CustomCount{"Number of custom matches"}
CustomCount --> |1| ReturnCustom["Return Classification(label, 0.85, line_ids)"]
CustomCount --> |>1| Unknown2["Return UNKNOWN, confidence=0.0"]
CustomCount --> |0| Fallback["_linear_fallback(text)"]
Fallback --> Gate{"Decision score >= MIN_DECISION_SCORE AND margin >= MIN_MARGIN?"}
Gate --> |Yes| ReturnModel["Return Classification(label, logistic(margin), [], from_model=True)"]
Gate --> |No| Unknown3["Return UNKNOWN, confidence=0.0"]
```

**Diagram sources**
- [classify.py:100-131](file://engine/classify.py#L100-L131)
- [classify.py:134-155](file://engine/classify.py#L134-L155)
- [classify.py:158-200](file://engine/classify.py#L158-L200)

Evaluation order summary:
1. Built-in spaced rules (highest priority)
2. Built-in squashed rules
3. Custom keyword matches from schemas (single match wins; multiple yields UNKNOWN)
4. Optional trained classifier fallback (gated by decision score and margin)

Keyword matching strategy:
- Spaced: word-boundary anchored search ignoring case.
- Squashed: substring match on uppercase alphanumeric-only string.
- Custom: first try spaced boundary match; if not found, try squashed substring match.

Confidence values:
- Spaced rule hit: 0.99
- Squashed rule hit: 0.97
- Single custom keyword match: 0.85
- Model fallback: logistic of margin, clamped to non-negative margin

Gating thresholds:
- MIN_DECISION_SCORE = 0.0
- MIN_MARGIN = 0.35

Evidence line IDs:
- For spaced hits, map matched needle to line IDs via squashed containment.
- For squashed hits, map span indices back to line IDs through the squash map.

**Section sources**
- [classify.py:30-97](file://engine/classify.py#L30-L97)
- [classify.py:100-131](file://engine/classify.py#L100-L131)
- [classify.py:134-155](file://engine/classify.py#L134-L155)
- [classify.py:158-200](file://engine/classify.py#L158-L200)

### Geometric Analysis of Text Layout
LineSet preserves geometry:
- Each TextLine carries id, text, score, box, and rotation.
- Aggregates include mean_score, low_share, and blank detection based on score thresholds.
- Views:
  - spaced: newline-separated lines for human readability and spaced rule matching.
  - squashed: uppercase alphanumeric-only string with a map from character index to line id for squashed rule matching and evidence mapping.

Construction:
- Rows are unpacked into (y, x, height, cleaned_text, score, box).
- Lines are grouped into visual rows using median line height and a bucket fraction, then sorted left-to-right within each row.

Downstream usage:
- Classification maps matches to line IDs for evidence.
- Extraction uses label adjacency and geometry to capture values after colons or on following lines.
- Confidence assessment uses per-line scores to determine field-level confidence.

```mermaid
classDiagram
class TextLine {
+int id
+string text
+float score
+tuple box
+float rotation
+height() int
+width() int
+as_dict() dict
}
class LineSet {
+TextLine[] lines
+int width
+int height
+float page_rotation
+spaced() string
+squashed() string
+line_for_squash_index(index) TextLine
+line(line_id) TextLine
+mean_score() float
+low_share() float
+blank() bool
+from_rows(rows, width, height, page_rotation) LineSet
+to_dicts(limit) dict[]
}
LineSet --> TextLine : "contains"
```

**Diagram sources**
- [lineset.py:31-57](file://engine/lineset.py#L31-L57)
- [lineset.py:59-129](file://engine/lineset.py#L59-L129)
- [lineset.py:132-179](file://engine/lineset.py#L132-L179)

**Section sources**
- [lineset.py:1-200](file://engine/lineset.py#L1-L200)

### Field Extraction and Uncertainty Tracking
Extraction is deterministic and geometry-aware:
- Label adjacency: labels like PROJECT NAME or CONTRACT NO are matched in squashed form; values are taken from the same line after a colon or from the next few lines.
- Re-spacing: free-text values returned as capital runs are segmented using the lexicon; uncertain segmentation is flagged.
- Volume and stamp markers: COA, COPY, ORIGINAL, FILE indicators are parsed and combined into volumeInfo.
- Evidence: each field records lineIds and rule name for traceability.

Uncertain spacing:
- If any evidence line has a score below threshold or re-spacing fails, the field is added to uncertain_spacing set.
- Confidence assessment uses this set to downgrade field confidence and add review reasons.

```mermaid
flowchart TD
Start(["read_fields(lineset, document_type)"]) --> Date["_read_date(...)"]
Date --> Series["_read_series(...)"]
Series --> Unit["_read_unit(...)"]
Unit --> Title["_read_title(...)"]
Title --> Volume["_volume_info(...)"]
Volume --> RecordEvidence["Record evidence and uncertain_spacing"]
RecordEvidence --> End(["Extraction(fields, evidence, uncertain_spacing)"])
```

**Diagram sources**
- [extract.py:141-163](file://engine/extract.py#L141-L163)
- [extract.py:169-231](file://engine/extract.py#L169-L231)
- [extract.py:234-317](file://engine/extract.py#L234-L317)
- [extract.py:343-449](file://engine/extract.py#L343-L449)

**Section sources**
- [extract.py:1-449](file://engine/extract.py#L1-L449)

### Confidence Calculation and Review Reasons
Confidence assessment combines:
- Blank cover detection
- Unknown document type
- Model-derived document type (from_model flag)
- Missing required fields
- Stamp completeness (COA vs ORIGINAL)
- Spacing uncertainty per field
- Per-field worst line score and heuristic rule flags

Overall confidence is capped at medium until blind-set calibration exists. Review reasons explain why a result needs verification.

```mermaid
flowchart TD
Start(["assess(extraction, lineset, document_type, type_line_ids, from_model)"]) --> Blank{"lineset.blank?"}
Blank --> |Yes| LowBlank["Assessment(low, ['blank_cover'], all fields low)"]
Blank --> |No| TypeCheck{"document_type == 'UNKNOWN' or from_model?"}
TypeCheck --> |Yes| AddReasons["Add 'unknown_type' or 'low_confidence:documentType'"]
TypeCheck --> |No| RequiredFields["Check REQUIRED_FIELDS missing"]
RequiredFields --> StampChecks["_stamp_reasons(volumeInfo)"]
StampChecks --> SpacingChecks["Check uncertain_spacing per field"]
SpacingChecks --> FieldScores["Compute per-field scores (low/medium/high)"]
FieldScores --> Overall["Determine overall confidence (capped at medium)"]
Overall --> Facts["facts_from(assessment, lineset)"]
Facts --> End(["Assessment(confidence, reasons, field_scores)"])
```

**Diagram sources**
- [confidence.py:38-104](file://engine/confidence.py#L38-L104)
- [confidence.py:107-163](file://engine/confidence.py#L107-L163)

**Section sources**
- [confidence.py:1-164](file://engine/confidence.py#L1-L164)

### Custom Classification Rules and Schema Integration
Custom document types are defined via schemas with detectionKeywords. The classifier:
- Skips built-in types when scanning custom schemas
- Matches keywords using spaced boundary search first, then squashed substring
- Returns UNKNOWN if multiple custom types match
- Stores detection keywords in the database schema for persistence

```mermaid
flowchart TD
Start(["_custom_matches(spaced, squashed, document_schemas)"]) --> Iterate["For each schema"]
Iterate --> Skip{"label empty or built-in?"}
Skip --> |Yes| NextSchema["Next schema"]
Skip --> |No| Keywords["For each keyword"]
Keywords --> SpacedMatch{"Word-boundary match in spaced?"}
SpacedMatch --> |Yes| RecordSpaced["Record label + line ids"]
SpacedMatch --> |No| SquashedMatch{"squash(keyword) in squashed?"}
SquashedMatch --> |Yes| RecordSquashed["Record label (no line ids)"]
SquashedMatch --> |No| NextKeyword["Next keyword"]
RecordSpaced --> NextSchema
RecordSquashed --> NextSchema
NextKeyword --> NextSchema
NextSchema --> Done["Return list of (label, line_ids)"]
```

**Diagram sources**
- [classify.py:134-155](file://engine/classify.py#L134-L155)
- [002-ocr-document-schemas.ts:18-33](file://migrations/002-ocr-document-schemas.ts#L18-L33)

**Section sources**
- [classify.py:134-155](file://engine/classify.py#L134-L155)
- [002-ocr-document-schemas.ts:1-33](file://migrations/002-ocr-document-schemas.ts#L1-L33)

### Relationship Between Classification and Field Extraction
Classification determines which canonical title and extraction rules apply:
- Canonical titles are assigned based on document type.
- Construction project covers use label adjacency and heading patterns to derive project names.
- Series codes may come from fund stamps or contract labels depending on document type.
- Volume info includes file indicators, BND IDs, check ranges, and stamp markers.

The pipeline passes the classified document type to extraction, which tailors field reading accordingly.

**Section sources**
- [extract.py:105-121](file://engine/extract.py#L105-L121)
- [extract.py:234-317](file://engine/extract.py#L234-L317)
- [extract.py:343-449](file://engine/extract.py#L343-L449)
- [pipeline.py:96-113](file://engine/pipeline.py#L96-L113)

## Dependency Analysis
The classification layer depends on:
- LineSet for geometry and views
- Normalize for digit folding, squashing, lexicon loading, and re-spacing
- Extract for field rules and evidence recording
- Confidence for assessment and review reasons
- Pipeline for orchestration and schema validation

```mermaid
graph TB
CL["classify.py"] --> LS["lineset.py"]
CL --> NM["normalize.py"]
EX["extract.py"] --> LS
EX --> NM
CF["confidence.py"] --> EX
CF --> LS
PL["pipeline.py"] --> CL
PL --> EX
PL --> CF
PL --> SC["schema.py"]
```

**Diagram sources**
- [classify.py:27-28](file://engine/classify.py#L27-L28)
- [extract.py:22-30](file://engine/extract.py#L22-L30)
- [confidence.py:18-19](file://engine/confidence.py#L18-L19)
- [pipeline.py:21-27](file://engine/pipeline.py#L21-L27)

**Section sources**
- [classify.py:1-222](file://engine/classify.py#L1-L222)
- [extract.py:1-449](file://engine/extract.py#L1-L449)
- [confidence.py:1-164](file://engine/confidence.py#L1-L164)
- [pipeline.py:1-164](file://engine/pipeline.py#L1-L164)

## Performance Considerations
- Image preprocessing caps dimension to bound detector memory while preserving accuracy; default maximum is 1600 px with a minimum floor.
- LineSet construction groups lines by median height and sorts within rows, avoiding expensive geometry computations downstream.
- Lexicon loading is cached; re-spacing uses dynamic programming with a maximum word length to limit search space.
- Classification rules are compiled once and applied in strict order; squashed pass avoids false negatives from condensed OCR output.
- Confidence assessment computes per-field scores efficiently using line IDs and aggregates.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- Blank or faded covers:
  - Behavior: returns UNKNOWN with low confidence and reason blank_cover.
  - Action: verify image quality and preprocessing parameters.
- Unknown document type:
  - Behavior: returns UNKNOWN with reason unknown_type and missing title.
  - Action: add appropriate detectionKeywords for custom types or ensure built-in keywords are present.
- Multiple custom keyword matches:
  - Behavior: returns UNKNOWN to avoid ambiguity.
  - Action: refine keywords to be more specific or unique.
- Model fallback abstains:
  - Behavior: returns None when decision score <= 0 or margin < 0.35.
  - Action: ensure model artifacts exist and are valid; consider improving training data or adjusting thresholds.
- Faint text lowers confidence:
  - Behavior: field scores become low; overall confidence becomes low; review reasons include low_confidence:<field>.
  - Action: improve OCR input quality or adjust preprocessing contrast.
- Spacing uncertainty:
  - Behavior: uncertain_spacing set populated; field scores downgraded; review reasons include spacing_uncertain:<field>.
  - Action: expand lexicon or improve OCR spacing; verify re-spacing logic.

Review reasons catalog:
- blank_cover
- unknown_type
- field_missing:<field>
- spacing_uncertain:<field>
- low_confidence:<field>
- low_confidence:documentType
- volume_stamp_incomplete:COA or ORIGINAL

**Section sources**
- [confidence.py:38-104](file://engine/confidence.py#L38-L104)
- [confidence.py:107-163](file://engine/confidence.py#L107-L163)
- [test_pipeline.py:174-189](file://engine/tests/test_pipeline.py#L174-L189)
- [test_pipeline.py:223-239](file://engine/tests/test_pipeline.py#L223-L239)

## Conclusion
The document classification layer uses a robust, transparent rule-based approach with optional model fallback. It prioritizes evidence from the page, enforces strict gating for model-derived classifications, and provides detailed review reasons. Custom document types are supported via schema-defined keywords, and geometric analysis ensures accurate field extraction even with challenging OCR output. Confidence is conservatively capped and explained, ensuring clerks can verify results reliably.

[No sources needed since this section summarizes without analyzing specific files]