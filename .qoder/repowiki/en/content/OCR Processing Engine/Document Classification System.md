# Document Classification System

<cite>
**Referenced Files in This Document**
- [classify.py](file://engine/classify.py)
- [confidence.py](file://engine/confidence.py)
- [lineset.py](file://engine/lineset.py)
- [extract.py](file://engine/extract.py)
- [pipeline.py](file://engine/pipeline.py)
- [normalize.py](file://engine/normalize.py)
- [schema.py](file://engine/schema.py)
- [lexicon.json](file://engine/lexicon.json)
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
This document explains the deterministic, rule-based document classification system used to identify binder cover types without relying on a language model during the read path. The pipeline converts OCR output into a geometry-aware line representation, applies keyword and pattern rules, optionally consults a trained classifier under strict confidence gates, extracts fields using label adjacency and re-spacing, and finally assigns per-field and overall confidence with human-readable review reasons.

The system is designed so that every classification decision can be traced back to specific recognized lines. When evidence is weak or ambiguous, the result is routed to review rather than silently filed. Custom document types are supported through schema-defined keywords, and extending the system means adding rules, keywords, or optional training artifacts while preserving the same response contract.

## Project Structure
The classification logic lives in the Python engine under `engine/`. The most relevant files for this documentation are:

- `lineset.py`: Geometry-preserving container for recognized text, including spaced and squashed views and line ID tracking.
- `classify.py`: Deterministic classification over spaced and squashed text, custom keyword matching, and optional linear model fallback.
- `extract.py`: Deterministic field extraction using label adjacency, regex patterns, and re-spacing.
- `confidence.py`: Per-field confidence assessment and review reason generation.
- `pipeline.py`: Orchestration from image bytes to validated `DocumentResult`.
- `normalize.py`: Digit folding, squashing, lexicon loading, and free-text re-spacing.
- `schema.py`: Pydantic models defining the API response contract.
- `lexicon.json`: Vocabulary used by the re-spacing algorithm.

```mermaid
graph TB
A["Image Bytes"] --> B["Preprocess<br/>engine/preprocess.py"]
B --> C["Engine Read<br/>engine/paddle_engine.py"]
C --> D["LineSet<br/>engine/lineset.py"]
D --> E["Classify<br/>engine/classify.py"]
E --> F["Extract Fields<br/>engine/extract.py"]
F --> G["Assess Confidence<br/>engine/confidence.py"]
G --> H["DocumentResult<br/>engine/schema.py"]
E -. "Optional Model" .-> I["Linear Fallback<br/>engine/classify.py"]
F -. "Lexicon" .-> J["Normalize & Lexicon<br/>engine/normalize.py + lexicon.json"]
```

**Diagram sources**
- [pipeline.py:62-164](file://engine/pipeline.py#L62-L164)
- [lineset.py:1-200](file://engine/lineset.py#L1-L200)
- [classify.py:100-222](file://engine/classify.py#L100-L222)
- [extract.py:141-449](file://engine/extract.py#L141-L449)
- [confidence.py:38-164](file://engine/confidence.py#L38-L164)
- [normalize.py:45-163](file://engine/normalize.py#L45-L163)
- [schema.py:40-72](file://engine/schema.py#L40-L72)

**Section sources**
- [README.md:1-53](file://README.md#L1-L53)
- [pipeline.py:1-164](file://engine/pipeline.py#L1-L164)

## Core Components
- LineSet: Holds recognized lines with IDs, scores, bounding boxes, rotation, and two derived views: spaced (human-readable rows) and squashed (A-Z0-9 only). It also provides helpers to map characters back to line IDs and compute aggregate signals like mean score and blank detection.
- Classifier: Applies built-in keyword rules against both spaced and squashed views, matches custom document type keywords from schemas, and optionally falls back to a linear model when artifacts exist and the decision boundary and margin thresholds are satisfied.
- Extractor: Uses label adjacency and regex patterns to extract title, unit code, series code, date coverage, and volume info. It records evidence as line IDs and flags uncertain spacing when re-spacing cannot fully segment values.
- Confidence Assessor: Computes per-field confidence based on line scores, heuristic rules, and spacing certainty. It caps overall confidence at medium until blind-set calibration exists and produces human-readable facts for the UI.
- Pipeline: Orchestrates preprocessing, engine read, classification, extraction, assessment, and validation into a single `DocumentResult` payload.

**Section sources**
- [lineset.py:31-200](file://engine/lineset.py#L31-L200)
- [classify.py:30-222](file://engine/classify.py#L30-L222)
- [extract.py:130-449](file://engine/extract.py#L130-L449)
- [confidence.py:31-164](file://engine/confidence.py#L31-L164)
- [pipeline.py:62-164](file://engine/pipeline.py#L62-L164)

## Architecture Overview
The classification workflow proceeds deterministically:

1. Preprocess the image and run the OCR engine to obtain a `LineSet`.
2. Classify the cover:
   - Built-in keyword rules on spaced text.
   - Built-in keyword rules on squashed text for condensed all-caps.
   - Custom document type keywords from schemas.
   - Optional linear model fallback gated by decision score and margin.
3. Extract fields using label adjacency and regexes; record evidence as line IDs.
4. Assess confidence per field and overall; generate review reasons.
5. Validate and return a `DocumentResult`.

```mermaid
sequenceDiagram
participant Client as "Client"
participant Pipeline as "Pipeline<br/>engine/pipeline.py"
participant Lineset as "LineSet<br/>engine/lineset.py"
participant Classifier as "Classifier<br/>engine/classify.py"
participant Extractor as "Extractor<br/>engine/extract.py"
participant Assessor as "Confidence<br/>engine/confidence.py"
participant Schema as "Schema<br/>engine/schema.py"
Client->>Pipeline : process_image(image_bytes, document_schemas)
Pipeline->>Lineset : read(image) -> LineSet
Pipeline->>Classifier : classify(lineset, document_schemas)
Classifier-->>Pipeline : Classification(document_type, confidence, line_ids, from_model)
Pipeline->>Extractor : read_fields(lineset, document_type)
Extractor-->>Pipeline : Extraction(fields, evidence, uncertain_spacing)
Pipeline->>Assessor : assess(extraction, lineset, document_type, type_line_ids, from_model)
Assessor-->>Pipeline : Assessment(confidence, reasons, field_scores)
Pipeline->>Schema : validate(payload)
Schema-->>Pipeline : DocumentResult
Pipeline-->>Client : DocumentResult
```

**Diagram sources**
- [pipeline.py:62-164](file://engine/pipeline.py#L62-L164)
- [lineset.py:60-179](file://engine/lineset.py#L60-L179)
- [classify.py:100-222](file://engine/classify.py#L100-L222)
- [extract.py:141-449](file://engine/extract.py#L141-L449)
- [confidence.py:38-164](file://engine/confidence.py#L38-L164)
- [schema.py:40-72](file://engine/schema.py#L40-L72)

## Detailed Component Analysis

### LineSet and Geometry-Based Detection
LineSet preserves geometry and reading order. It builds:
- Spaced view: newline-separated recognized lines.
- Squashed view: uppercase alphanumeric string with a character-to-line-ID map.

It supports:
- Row grouping by median line height fraction.
- Left-to-right ordering within rows.
- Blank detection based on presence and recognition scores.
- Mean score and low-share metrics.
- Mapping from squashed index to original line ID.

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
+line_for_squash_index(index) TextLine|None
+line(line_id) TextLine|None
+mean_score() float
+low_share() float
+blank() bool
+from_rows(rows, width, height, page_rotation) LineSet
+to_dicts(limit) dict[]
}
LineSet --> TextLine : "contains"
```

**Diagram sources**
- [lineset.py:31-200](file://engine/lineset.py#L31-L200)

**Section sources**
- [lineset.py:1-200](file://engine/lineset.py#L1-L200)

### Deterministic Classification Rules
Built-in rules match against spaced text first, then squashed text. Each rule returns a high confidence value and the line IDs where the matched needle appears. Custom document types are matched via schema-provided `detectionKeywords`, with word-boundary checks on spaced text and a squashed fallback. If multiple custom types match, the result is `UNKNOWN`. An optional linear model fallback is gated by minimum decision score and margin thresholds; its confidence is logistic-transformed from the margin and marked as a model guess.

```mermaid
flowchart TD
Start(["Start classify"]) --> CheckBlank{"LineSet blank?"}
CheckBlank --> |Yes| ReturnUnknown["Return UNKNOWN, 0.0, []"]
CheckBlank --> |No| SpacedRules["Match built-in rules on spaced text"]
SpacedRules --> SpacedHit{"Any hit?"}
SpacedHit --> |Yes| ReturnSpaced["Return label, 0.99, line_ids"]
SpacedHit --> |No| SquashedRules["Match built-in rules on squashed text"]
SquashedRules --> SquashedHit{"Any hit?"}
SquashedHit --> |Yes| ReturnSquashed["Return label, 0.97, line_ids"]
SquashedHit --> |No| CustomMatches["Match custom keywords from schemas"]
CustomMatches --> CustomCount{"Number of custom matches"}
CustomCount --> |Exactly 1| ReturnCustom["Return label, 0.85, line_ids"]
CustomCount --> |More than 1| ReturnUnknown2["Return UNKNOWN, 0.0, []"]
CustomCount --> |None| LinearFallback["Try linear model if artifacts exist"]
LinearFallback --> GateCheck{"Decision score >= min and margin >= min?"}
GateCheck --> |Yes| ReturnModel["Return label, logistic(margin), [], from_model=True"]
GateCheck --> |No| ReturnUnknown3["Return UNKNOWN, 0.0, []"]
```

**Diagram sources**
- [classify.py:100-222](file://engine/classify.py#L100-L222)

Key behaviors:
- Spaced rules use word boundaries and case-insensitive patterns.
- Squashed rules target condensed all-caps runs.
- Custom keywords are checked with word boundaries on spaced text; a squashed substring check is a fallback.
- Model fallback requires both artifacts and sufficient margins; otherwise it returns `None`, which becomes `UNKNOWN`.

**Section sources**
- [classify.py:30-222](file://engine/classify.py#L30-L222)

### Keyword Matching Algorithms
- Word-boundary matching on spaced text ensures exact phrases like "CHECKS ISSUED" or "ADVICE TO DEBIT" are detected even when OCR introduces extra spaces.
- Squashed matching handles de-spaced transcripts such as "CHECKSISSUED".
- Custom keywords use escaped needles and word boundaries on spaced text; if no spaced match, the normalized keyword is searched in the squashed view.
- Evidence line IDs are computed by scanning the LineSet for lines whose squashed text contains the needle.

Complexity considerations:
- Pattern search is linear in text length per rule.
- Line ID mapping uses squashed containment checks across lines, typically O(L) where L is the number of lines.

**Section sources**
- [classify.py:68-97](file://engine/classify.py#L68-L97)
- [classify.py:134-155](file://engine/classify.py#L134-L155)
- [classify.py:203-222](file://engine/classify.py#L203-L222)

### Confidence Scoring and Review Reasons
Confidence assessment combines:
- Recognition line scores for evidence lines.
- Whether the rule is heuristic (e.g., project label, contract label, stamp markers).
- Uncertain spacing flags from re-spacing failures.

Per-field scoring:
- Low if worst line score below threshold or spacing uncertain.
- Medium if heuristic or moderate line score.
- High only for clean evidence above the high threshold.

Overall confidence:
- Capped at medium until blind-set calibration exists.
- Reasons include blank cover, unknown type, missing required fields, spacing uncertainty, low-confidence fields, and incomplete volume stamps.

Facts generation translates reasons into clerk-readable notes, including mean recognition confidence and explanations for model-derived document types.

```mermaid
flowchart TD
Start(["Assess"]) --> BlankCheck{"LineSet blank?"}
BlankCheck --> |Yes| LowBlank["Return low, ['blank_cover'], all fields low"]
BlankCheck --> |No| TypeCheck{"document_type == UNKNOWN or from_model?"}
TypeCheck --> |Yes| AddReason["Add 'unknown_type' or 'low_confidence:documentType'"]
TypeCheck --> |No| RequiredFields["Check required fields"]
RequiredFields --> SpacingFlags["Flag spacing uncertain fields"]
SpacingFlags --> FieldScores["Compute per-field scores from line scores and heuristics"]
FieldScores --> Overall["Cap overall confidence at medium"]
Overall --> Facts["Generate facts_from(assessment, lineset)"]
Facts --> End(["Return Assessment"])
```

**Diagram sources**
- [confidence.py:38-164](file://engine/confidence.py#L38-L164)

**Section sources**
- [confidence.py:1-164](file://engine/confidence.py#L1-L164)

### Field Extraction and Relationship to Classification
Field extraction depends on the classified document type:
- Canonical titles are assigned for known types.
- Construction projects use label adjacency to find project names and contract numbers.
- Series codes derive from fund stamps or contract labels depending on type.
- Unit codes come from office stamp markers.
- Date coverage uses robust patterns for both spaced and dense dates.
- Volume info aggregates file indicators, BND markers, check ranges, and stamp markers.

Evidence is recorded as line IDs for each field, enabling traceability. Uncertain spacing is flagged when re-spacing fails, ensuring the UI shows raw reads instead of confident guesses.

```mermaid
sequenceDiagram
participant Pipeline as "Pipeline"
participant Extractor as "Extractor"
participant Normalize as "Normalize"
participant Lineset as "LineSet"
Pipeline->>Extractor : read_fields(lineset, document_type)
Extractor->>Normalize : load_lexicon(), respace_value(value, words)
Normalize-->>Extractor : respaced, certain
Extractor->>Lineset : label_adjacent_value(lineset, needle)
Lineset-->>Extractor : value, line_ids
Extractor-->>Pipeline : Extraction(fields, evidence, uncertain_spacing)
```

**Diagram sources**
- [extract.py:141-449](file://engine/extract.py#L141-L449)
- [normalize.py:120-163](file://engine/normalize.py#L120-L163)
- [lineset.py:94-103](file://engine/lineset.py#L94-L103)

**Section sources**
- [extract.py:130-449](file://engine/extract.py#L130-L449)
- [normalize.py:1-163](file://engine/normalize.py#L1-L163)

### Custom Document Type Detection and Extending the System
Custom document types are defined by schemas with `documentType` and `detectionKeywords`. The classifier:
- Skips built-in types.
- Matches keywords with word boundaries on spaced text.
- Falls back to squashed substring matching.
- Returns `UNKNOWN` if multiple custom types match.

To extend:
- Add new built-in rules in the classifier’s rule tuples.
- Add custom keywords in schema definitions.
- Optionally train and place model artifacts; ensure decision score and margin thresholds are met.
- Update extraction rules if new fields depend on the new type.

Example rule configuration patterns:
- Exact phrase matching with word boundaries.
- Flexible token order for compound terms.
- Case-insensitive matching across spaced and squashed views.

Confidence thresholds:
- Built-in spaced rules: 0.99.
- Built-in squashed rules: 0.97.
- Single custom keyword match: 0.85.
- Model fallback: logistic of margin, clamped to non-negative margin, with minimum decision score and margin gates.

Debugging classification decisions:
- Inspect `typeConfidence` and `reviewReasons`.
- Use `fieldEvidence.lineIds` to locate supporting lines.
- Check `uncertain_spacing` for re-spacing failures.
- Review `facts_from` output for human-readable explanations.

**Section sources**
- [classify.py:100-222](file://engine/classify.py#L100-L222)
- [confidence.py:133-164](file://engine/confidence.py#L133-L164)

## Dependency Analysis
The classification system has clear layering:
- `pipeline.py` orchestrates calls and validates output.
- `classify.py` depends on `lineset.py` and `normalize.py`.
- `extract.py` depends on `lineset.py` and `normalize.py`.
- `confidence.py` depends on `extract.py` and `lineset.py`.
- `schema.py` defines the final payload contract.

```mermaid
graph LR
Pipeline["pipeline.py"] --> Classify["classify.py"]
Pipeline --> Extract["extract.py"]
Pipeline --> Confidence["confidence.py"]
Pipeline --> Schema["schema.py"]
Classify --> Lineset["lineset.py"]
Classify --> Normalize["normalize.py"]
Extract --> Lineset
Extract --> Normalize
Confidence --> Extract
Confidence --> Lineset
```

**Diagram sources**
- [pipeline.py:21-27](file://engine/pipeline.py#L21-L27)
- [classify.py:27-28](file://engine/classify.py#L27-L28)
- [extract.py:22-30](file://engine/extract.py#L22-L30)
- [confidence.py:18-19](file://engine/confidence.py#L18-L19)

**Section sources**
- [pipeline.py:1-164](file://engine/pipeline.py#L1-L164)
- [classify.py:1-222](file://engine/classify.py#L1-L222)
- [extract.py:1-449](file://engine/extract.py#L1-L449)
- [confidence.py:1-164](file://engine/confidence.py#L1-L164)

## Performance Considerations
- Rule matching is fast and deterministic; avoid overly broad patterns that scan large texts repeatedly.
- Squashed view construction is linear in total characters and cached per LineSet.
- Re-spacing uses dynamic programming with a maximum word length; keep the lexicon focused to reduce backtracking.
- Model fallback is optional and guarded; absence of artifacts avoids unnecessary overhead.
- Preprocessing caps image dimensions to bound detector memory and latency.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- Unknown document type:
  - Verify built-in rules and custom keywords.
  - Ensure keywords appear in spaced or squashed text.
  - Check for conflicting custom keywords causing multiple matches.
- Low confidence:
  - Inspect line scores and evidence line IDs.
  - Look for spacing uncertainty flags.
  - Confirm required fields are present.
- Incorrect field values:
  - Check label adjacency logic and colon handling.
  - Validate re-spacing results and lexicon coverage.
  - Review heuristic rules and their evidence.

Debugging steps:
- Print `typeConfidence` and `reviewReasons`.
- Map `fieldEvidence.lineIds` to `LineSet` entries.
- Use `facts_from` to understand why confidence is capped or reasons were added.
- Test with fake engine rows to isolate rule behavior without Paddle.

**Section sources**
- [confidence.py:133-164](file://engine/confidence.py#L133-L164)
- [classify.py:100-222](file://engine/classify.py#L100-L222)
- [extract.py:141-449](file://engine/extract.py#L141-L449)

## Conclusion
The classification system replaces AI inference in the read path with deterministic rules, keyword matching, geometry-aware extraction, and conservative confidence gating. Every decision is traceable to recognized lines, and uncertain or ambiguous cases are routed to review with clear reasons. Extending the system involves adding rules, keywords, or optional model artifacts while maintaining the response contract and evidence tracking.

[No sources needed since this section summarizes without analyzing specific files]