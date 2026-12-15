# Confidence Assessment Layer

<cite>
**Referenced Files in This Document**
- [confidence.py](file://engine/confidence.py)
- [extract.py](file://engine/extract.py)
- [classify.py](file://engine/classify.py)
- [pipeline.py](file://engine/pipeline.py)
- [lineset.py](file://engine/lineset.py)
- [normalize.py](file://engine/normalize.py)
- [schema.py](file://engine/schema.py)
- [server.ts](file://server.ts)
- [003-engine-runs.ts](file://migrations/003-engine-runs.ts)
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
This document explains the confidence assessment layer that evaluates the overall quality and reliability of extracted document data. It covers how OCR confidence, classification certainty, field completeness, and geometric consistency are combined into per-field scores and an overall rating. It also documents how review reasons are generated, how facts are produced for clerks, and how these signals influence downstream processing and user workflows.

## Project Structure
The confidence assessment is implemented as a dedicated module that consumes extraction results and line geometry to produce:
- An overall confidence rating (high, medium, low)
- A deduplicated list of review reasons
- Per-field confidence labels
- Human-readable facts explaining the rating

```mermaid
graph TB
subgraph "Engine"
P["pipeline.py"]
C["classify.py"]
E["extract.py"]
L["lineset.py"]
N["normalize.py"]
S["schema.py"]
F["confidence.py"]
end
P --> C
P --> E
P --> F
E --> L
E --> N
F --> L
F --> E
P --> S
```

**Diagram sources**
- [pipeline.py:1-164](file://engine/pipeline.py#L1-L164)
- [classify.py:1-222](file://engine/classify.py#L1-L222)
- [extract.py:1-449](file://engine/extract.py#L1-L449)
- [lineset.py:1-200](file://engine/lineset.py#L1-L200)
- [normalize.py:1-163](file://engine/normalize.py#L1-L163)
- [schema.py:1-72](file://engine/schema.py#L1-L72)
- [confidence.py:1-164](file://engine/confidence.py#L1-L164)

**Section sources**
- [pipeline.py:1-164](file://engine/pipeline.py#L1-L164)
- [confidence.py:1-164](file://engine/confidence.py#L1-L164)

## Core Components
- Assessment model: carries overall confidence, reasons, and per-field scores.
- assess(): computes field-level scores from OCR line scores, rule type, spacing uncertainty, and required fields; derives overall confidence.
- facts_from(): converts assessment reasons into clerk-friendly notes.
- Extraction: records field values, evidence (line ids and rule), and uncertain spacing flags.
- LineSet: provides per-line OCR scores, geometry, and aggregate metrics used by assessment.
- Classification: supplies document type verdict, its confidence, and whether it came from rules or a trained model.

Key behaviors:
- Overall confidence is capped at medium until blind-set calibration exists.
- Any low-confidence field forces overall low.
- Reasons include missing required fields, spacing uncertainty, heuristic rules, faint OCR, and model-derived type.

**Section sources**
- [confidence.py:1-164](file://engine/confidence.py#L1-L164)
- [extract.py:130-163](file://engine/extract.py#L130-L163)
- [lineset.py:105-129](file://engine/lineset.py#L105-L129)
- [classify.py:54-66](file://engine/classify.py#L54-L66)

## Architecture Overview
The pipeline orchestrates preprocessing, OCR reading, classification, extraction, and assessment. The assessment step uses both extraction metadata and line geometry to compute confidence.

```mermaid
sequenceDiagram
participant Client as "Client"
participant Server as "server.ts"
participant Pipeline as "pipeline.build_result()"
participant Classify as "classify.classify()"
participant Extract as "extract.read_fields()"
participant Assess as "confidence.assess()"
participant Lineset as "lineset.LineSet"
Client->>Server : POST /ocr
Server->>Pipeline : build_result(lineset, schemas)
Pipeline->>Classify : classify(lineset, schemas)
Classify-->>Pipeline : {document_type, confidence, line_ids, from_model}
Pipeline->>Extract : read_fields(lineset, document_type)
Extract-->>Pipeline : Extraction(fields, evidence, uncertain_spacing)
Pipeline->>Assess : assess(extraction, lineset, document_type, type_line_ids, from_model)
Assess->>Lineset : read per-line scores and geometry
Lineset-->>Assess : scores, mean_score, blank
Assess-->>Pipeline : Assessment(confidence, reasons, field_scores)
Pipeline-->>Server : DocumentResult payload
Server-->>Client : JSON with confidence, reasons, fieldScores, lines
```

**Diagram sources**
- [pipeline.py:88-164](file://engine/pipeline.py#L88-L164)
- [classify.py:100-131](file://engine/classify.py#L100-L131)
- [extract.py:141-163](file://engine/extract.py#L141-L163)
- [confidence.py:38-104](file://engine/confidence.py#L38-L104)
- [lineset.py:99-129](file://engine/lineset.py#L99-L129)

## Detailed Component Analysis

### Assessment Model and Scoring Rules
The assessment model encapsulates:
- confidence: one of high, medium, low
- reasons: deduplicated list of reason codes
- field_scores: per-field label mapping

Scoring logic:
- Blank pages return low with a specific reason and all fields marked low.
- Unknown document type adds a reason.
- If classification came from a trained model, add a reason to force review.
- Missing required fields add reasons.
- Spacing uncertainty on title or seriesCode adds reasons.
- For each non-empty field:
  - Gather OCR line scores associated with the field via evidence line ids.
  - Compute worst score among those lines.
  - Mark low if worst < LOW_LINE_SCORE or spacing uncertain.
  - Mark medium if heuristic rule or worst < HIGH_LINE_SCORE.
  - Otherwise mark high.
- Overall confidence:
  - low if any field is low
  - medium if there are reasons or any field is medium
  - otherwise medium (capped)

Thresholds:
- LOW_LINE_SCORE = 0.6
- HIGH_LINE_SCORE = 0.85

Heuristic rules considered less certain:
- project_label
- contract_label
- stamp_markers

Required fields:
- title must be present; empty title triggers a review reason.

```mermaid
flowchart TD
Start(["assess()"]) --> CheckBlank{"lineset.blank?"}
CheckBlank --> |Yes| LowAll["Return low<br/>reasons=['blank_cover']<br/>field_scores=all 'low'"]
CheckBlank --> |No| TypeCheck{"document_type == UNKNOWN?"}
TypeCheck --> |Yes| AddUnknown["Add reason 'unknown_type'"]
TypeCheck --> |No| FromModel{"from_model?"}
FromModel --> |Yes| AddModel["Add reason 'low_confidence:documentType'"]
FromModel --> |No| Required["Check required fields<br/>add 'field_missing:title' if empty"]
AddUnknown --> Required
AddModel --> Required
Required --> Spacing["Add 'spacing_uncertain:title|seriesCode' if flagged"]
Spacing --> Fields["For each field with value:<br/>gather line scores<br/>compute worst<br/>apply thresholds"]
Fields --> Aggregate["Aggregate overall confidence<br/>cap at medium"]
Aggregate --> Dedup["Deduplicate reasons"]
Dedup --> End(["Return Assessment"])
```

**Diagram sources**
- [confidence.py:38-104](file://engine/confidence.py#L38-L104)

**Section sources**
- [confidence.py:21-28](file://engine/confidence.py#L21-L28)
- [confidence.py:38-104](file://engine/confidence.py#L38-L104)

### Evidence and Field-Level Scoring
Field scoring depends on:
- OCR line scores tied to the field via evidence.lineIds
- Whether the rule is heuristic
- Whether free-text re-spacing was uncertain

Evidence recording:
- Extraction.record(field_name, rule, line_ids) stores which lines contributed to a field and which rule claimed it.
- Uncertain spacing is tracked in Extraction.uncertain_spacing when respace_value cannot confidently segment text.

Line score access:
- Confidence reads per-line scores through LineSet.line(line_id).score.
- Worst score across contributing lines determines low/medium/high.

```mermaid
classDiagram
class Assessment {
+string confidence
+string[] reasons
+dict~string,string~ field_scores
}
class Extraction {
+dict~string,string~ fields
+dict~string,dict~ evidence
+set~string~ uncertain_spacing
+record(field_name, rule, line_ids) void
}
class LineSet {
+TextLine[] lines
+mean_score float
+blank bool
+line(id) TextLine
}
class TextLine {
+int id
+string text
+float score
+tuple box
}
Assessment --> Extraction : "uses"
Assessment --> LineSet : "reads line scores"
LineSet --> TextLine : "contains"
```

**Diagram sources**
- [confidence.py:31-35](file://engine/confidence.py#L31-L35)
- [extract.py:130-139](file://engine/extract.py#L130-L139)
- [lineset.py:31-57](file://engine/lineset.py#L31-L57)
- [lineset.py:59-129](file://engine/lineset.py#L59-L129)

**Section sources**
- [extract.py:130-163](file://engine/extract.py#L130-L163)
- [lineset.py:99-129](file://engine/lineset.py#L99-L129)
- [confidence.py:75-104](file://engine/confidence.py#L75-L104)

### Review Reason Determination and Facts Generation
Reason categories:
- blank_cover
- unknown_type
- low_confidence:documentType
- field_missing:title
- spacing_uncertain:title|seriesCode
- volume_stamp_incomplete:COA|ORIGINAL
- low_confidence:{field}

Facts generation:
- Converts reasons into human-readable sentences.
- Includes recognized line count and mean OCR confidence.
- Explains missing fields, spacing issues, model-derived type, and incomplete stamps.

```mermaid
flowchart TD
RStart(["facts_from(assessment, lineset)"]) --> Blank{"lineset.blank?"}
Blank --> |Yes| FactBlank["Append 'No printed text...'"]
Blank --> |No| Reasons["Iterate assessment.reasons"]
Reasons --> Kind{"reason kind"}
Kind --> |field_missing| FactMissing["Append 'No {detail} could be read...'"]
Kind --> |spacing_uncertain| FactSpacing["Append 'The {detail} was read but spacing...'"]
Kind --> |low_confidence:documentType| FactDocType["Append classifier note..."]
Kind --> |volume_stamp_incomplete| FactStamp["Append stamp missing note..."]
Kind --> |low_confidence| FactLow["Append 'The {detail} came from faint/heuristic...'"]
FactBlank --> End(["Return facts"])
FactMissing --> End
FactSpacing --> End
FactDocType --> End
FactStamp --> End
FactLow --> End
```

**Diagram sources**
- [confidence.py:133-163](file://engine/confidence.py#L133-L163)

**Section sources**
- [confidence.py:107-163](file://engine/confidence.py#L107-L163)

### Geometric Consistency and OCR Confidence Integration
Geometric consistency is reflected by:
- Using line boxes and IDs to associate OCR evidence with fields
- Detecting spacing uncertainty when free-text re-spacing fails
- Computing worst OCR score among contributing lines

OCR confidence integration:
- Each TextLine has a score from the OCR engine
- Mean score and blank detection are available on LineSet
- Assessment uses per-line scores to determine field-level confidence

Normalization helpers:
- Digit folding repairs confusable glyphs within digit runs
- Respacing recovers word gaps in condensed all-caps runs and flags uncertainty when segmentation is not confident

**Section sources**
- [lineset.py:31-57](file://engine/lineset.py#L31-L57)
- [lineset.py:105-129](file://engine/lineset.py#L105-L129)
- [normalize.py:45-60](file://engine/normalize.py#L45-L60)
- [normalize.py:120-163](file://engine/normalize.py#L120-L163)

### Classification Certainty and Its Influence
Classification produces:
- document_type
- confidence (rule-based vs model-based)
- line_ids for evidence
- from_model flag

Influence on assessment:
- If from_model is true, assessment adds a reason to force review even if other evidence is clean.
- Rule matches yield higher confidence than model guesses.
- Custom keyword matches have intermediate confidence.

Thresholds and gates:
- Rule matches: fixed high confidence
- Squashed rule matches: slightly lower fixed confidence
- Custom keyword match: moderate confidence
- Model fallback: decision boundary and margin gating; logistic conversion yields ordering score, not calibrated probability

**Section sources**
- [classify.py:54-66](file://engine/classify.py#L54-L66)
- [classify.py:100-131](file://engine/classify.py#L100-L131)
- [classify.py:158-201](file://engine/classify.py#L158-L201)

### Downstream Processing Decisions
- server.ts validates confidence values and routes them into storage and UI.
- Database schema persists confidence, review reasons, field evidence, and lines for auditing and debugging.
- UI displays confidence reasons and field evidence to guide clerks.

```mermaid
sequenceDiagram
participant Pipeline as "pipeline.build_result()"
participant Schema as "schema.DocumentResult"
participant Server as "server.ts"
participant DB as "SQLite (engine_runs)"
Pipeline->>Schema : model_validate(payload)
Schema-->>Pipeline : validated result
Pipeline-->>Server : JSON payload
Server->>DB : INSERT engine_runs (confidence, review_reasons_json, field_evidence_json, lines_json)
Server-->>UI : confidence, confidenceReason, reviewReasons, fieldScores, lines
```

**Diagram sources**
- [pipeline.py:148-163](file://engine/pipeline.py#L148-L163)
- [schema.py:40-72](file://engine/schema.py#L40-L72)
- [server.ts:842-893](file://server.ts#L842-L893)
- [003-engine-runs.ts:11-38](file://migrations/003-engine-runs.ts#L11-L38)

**Section sources**
- [server.ts:842-893](file://server.ts#L842-L893)
- [003-engine-runs.ts:11-38](file://migrations/003-engine-runs.ts#L11-L38)

## Dependency Analysis
Confidence assessment depends on:
- Extraction evidence and uncertain spacing
- LineSet geometry and OCR scores
- Classification verdict and from_model flag
- Normalization utilities for digit folding and respacing
- Schema validation for output contract

```mermaid
graph LR
Confidence["confidence.py"] --> Extraction["extract.py"]
Confidence --> Lineset["lineset.py"]
Confidence --> Normalize["normalize.py"]
Pipeline["pipeline.py"] --> Confidence
Pipeline --> Classify["classify.py"]
Pipeline --> Extract["extract.py"]
Pipeline --> Schema["schema.py"]
```

**Diagram sources**
- [confidence.py:1-164](file://engine/confidence.py#L1-L164)
- [extract.py:1-449](file://engine/extract.py#L1-L449)
- [lineset.py:1-200](file://engine/lineset.py#L1-L200)
- [normalize.py:1-163](file://engine/normalize.py#L1-L163)
- [pipeline.py:1-164](file://engine/pipeline.py#L1-L164)
- [classify.py:1-222](file://engine/classify.py#L1-L222)
- [schema.py:1-72](file://engine/schema.py#L1-L72)

**Section sources**
- [pipeline.py:1-164](file://engine/pipeline.py#L1-L164)
- [confidence.py:1-164](file://engine/confidence.py#L1-L164)

## Performance Considerations
- Assessment iterates over fields and evidence line ids; keep evidence minimal and accurate to avoid unnecessary lookups.
- LineSet.mean_score and blank detection are O(n) over lines; use sparingly in hot paths.
- Respacing uses dynamic programming with bounded word length; lexicon size impacts segmentation cost.
- Avoid recomputing normalization caches; load_lexicon is cached.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common low-confidence scenarios and actions:
- Blank cover:
  - Reason: blank_cover
  - Action: Retake image; ensure lighting and focus
- Unknown type:
  - Reason: unknown_type
  - Action: Verify cover content; consider adding custom keywords
- Model-derived type:
  - Reason: low_confidence:documentType
  - Action: Clerk verifies type against cover before filing
- Missing required fields:
  - Reason: field_missing:title
  - Action: Confirm title presence; adjust OCR or cropping
- Spacing uncertainty:
  - Reason: spacing_uncertain:title|seriesCode
  - Action: Improve OCR quality; update lexicon if needed
- Incomplete volume stamps:
  - Reason: volume_stamp_incomplete:COA|ORIGINAL
  - Action: Check physical stamps; reconcile COA and ORIGINAL marks
- Faint or heuristic evidence:
  - Reason: low_confidence:{field}
  - Action: Inspect field evidence lines; correct manually if needed

Debugging steps:
- Inspect fieldEvidence to see which lines contributed to a field.
- Review fieldScores to identify problematic fields.
- Use confidenceReason and reviewReasons to understand why a cover needs review.
- Persisted engine_runs rows contain raw text, lines, and evidence for post-hoc analysis.

**Section sources**
- [confidence.py:107-163](file://engine/confidence.py#L107-L163)
- [pipeline.py:115-141](file://engine/pipeline.py#L115-L141)
- [003-engine-runs.ts:11-38](file://migrations/003-engine-runs.ts#L11-L38)

## Conclusion
The confidence assessment layer combines OCR confidence, classification certainty, field completeness, and geometric consistency to produce reliable, auditable ratings. It enforces conservative overall confidence, generates explicit review reasons, and exposes field-level evidence to support clerks. These signals drive downstream routing, persistence, and UI presentation, ensuring that uncertain results are surfaced rather than silently filed.

[No sources needed since this section summarizes without analyzing specific files]