# Multi-Factor Confidence Assessment

<cite>
**Referenced Files in This Document**
- [confidence.py](file://engine/confidence.py)
- [pipeline.py](file://engine/pipeline.py)
- [extract.py](file://engine/extract.py)
- [classify.py](file://engine/classify.py)
- [lineset.py](file://engine/lineset.py)
- [normalize.py](file://engine/normalize.py)
- [test_pipeline.py](file://engine/tests/test_pipeline.py)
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
This document explains the multi-factor confidence assessment system used to decide whether an extracted cover should be filed automatically or sent for human review. It focuses on how confidence scores are calculated from OCR quality, classification certainty, field completeness, and geometric consistency. It documents the assess function, the facts_from helper that generates human-readable reasons, and how review reasons are determined. It also covers confidence thresholds, field-level scoring, and how confidence affects the review workflow, with examples and guidance for adjusting parameters.

## Project Structure
The confidence system is implemented in the engine layer and integrates into the image processing pipeline:

- Preprocessing and OCR produce a LineSet containing per-line text, geometry, and OCR confidence.
- Classification determines the document type using rules, custom keywords, and optionally a trained classifier.
- Extraction derives fields and records evidence linking each field to the lines that produced it.
- Confidence assessment evaluates multiple factors and produces an overall rating, per-field scores, and review reasons.
- The pipeline builds the final API payload including confidence, reasons, and field evidence.

```mermaid
graph TB
A["Image Bytes"] --> B["Preprocess"]
B --> C["OCR Engine<br/>LineSet"]
C --> D["Classify<br/>documentType + lineIds"]
D --> E["Extract Fields<br/>evidence + uncertain_spacing"]
E --> F["Assess<br/>overall + fieldScores + reasons"]
F --> G["Build Result<br/>API payload"]
```

**Diagram sources**
- [pipeline.py:62-163](file://engine/pipeline.py#L62-L163)
- [classify.py:100-131](file://engine/classify.py#L100-L131)
- [extract.py:141-163](file://engine/extract.py#L141-L163)
- [confidence.py:38-104](file://engine/confidence.py#L38-L104)

**Section sources**
- [pipeline.py:1-164](file://engine/pipeline.py#L1-L164)
- [classify.py:1-222](file://engine/classify.py#L1-L222)
- [extract.py:1-449](file://engine/extract.py#L1-L449)
- [confidence.py:1-164](file://engine/confidence.py#L1-L164)

## Core Components
- Assessment dataclass holds the overall confidence level, deduplicated review reasons, and per-field scores.
- assess computes the overall rating and per-field scores based on OCR line scores, heuristic rule usage, spacing uncertainty, required fields, stamp completeness, and model-derived classification.
- facts_from converts reasons into clerk-friendly explanations.
- extract provides field values, evidence mapping (line IDs and rule names), and uncertain spacing flags.
- classify returns document type, confidence, and evidence line IDs; when the result comes from the trained classifier, it is marked as from_model so assess can force review.
- lineset provides per-line OCR scores, mean score, blank detection, and geometry-backed views.
- normalize supports digit folding and free-text re-spacing, which feed into uncertain spacing and field completeness.

Key constants and structures:
- LOW_LINE_SCORE = 0.6
- HIGH_LINE_SCORE = 0.85
- REQUIRED_FIELDS = ("title",)
- HEURISTIC_RULES = {"project_label", "contract_label", "stamp_markers"}

**Section sources**
- [confidence.py:21-35](file://engine/confidence.py#L21-L35)
- [confidence.py:38-104](file://engine/confidence.py#L38-L104)
- [extract.py:130-163](file://engine/extract.py#L130-L163)
- [classify.py:54-66](file://engine/classify.py#L54-L66)
- [lineset.py:31-129](file://engine/lineset.py#L31-L129)
- [normalize.py:45-163](file://engine/normalize.py#L45-L163)

## Architecture Overview
The pipeline orchestrates the steps and passes results to assess. The assess function aggregates multiple signals to determine whether a cover is safe to file or requires review.

```mermaid
sequenceDiagram
participant Client as "Client"
participant Pipeline as "build_result"
participant Classify as "classify"
participant Extract as "read_fields"
participant Assess as "assess"
participant Facts as "facts_from"
Client->>Pipeline : process_image(image_bytes)
Pipeline->>Pipeline : preprocess()
Pipeline->>Pipeline : reader.read() -> LineSet
Pipeline->>Classify : classify(lineset, schemas)
Classify-->>Pipeline : document_type, confidence, line_ids, from_model
Pipeline->>Extract : read_fields(lineset, document_type)
Extract-->>Pipeline : fields, evidence, uncertain_spacing
Pipeline->>Assess : assess(extraction, lineset, document_type, type_line_ids, from_model)
Assess-->>Pipeline : Assessment(confidence, reasons, field_scores)
Pipeline->>Facts : facts_from(assessment, lineset)
Facts-->>Pipeline : human-readable notes
Pipeline-->>Client : DocumentResult payload
```

**Diagram sources**
- [pipeline.py:62-163](file://engine/pipeline.py#L62-L163)
- [classify.py:100-131](file://engine/classify.py#L100-L131)
- [extract.py:141-163](file://engine/extract.py#L141-L163)
- [confidence.py:38-104](file://engine/confidence.py#L38-L104)
- [confidence.py:133-163](file://engine/confidence.py#L133-L163)

## Detailed Component Analysis

### Confidence Assessment Logic
The assess function implements the multi-factor evaluation:

- Blank cover: immediate low confidence and all fields marked low.
- Unknown type or model-derived type: adds a reason requiring review.
- Required fields: missing title triggers a reason.
- Stamp completeness: checks COA vs ORIGINAL marks; missing one adds a reason.
- Spacing uncertainty: if title or seriesCode could not be reliably segmented, add a reason.
- Per-field scoring:
  - Gather OCR line scores for the lines that produced the field value.
  - If worst line score < LOW_LINE_SCORE or spacing is uncertain, mark field low and add low_confidence:name.
  - Else if heuristic rule was used or worst score < HIGH_LINE_SCORE, mark field medium.
  - Otherwise mark field high.
- Overall confidence:
  - Any low field score => low.
  - Any reasons or any medium field score => medium.
  - Otherwise capped at medium until calibration exists.

```mermaid
flowchart TD
Start(["assess Entry"]) --> BlankCheck{"Lineset blank?"}
BlankCheck --> |Yes| LowAll["Return low<br/>reasons=['blank_cover']<br/>field_scores=low"]
BlankCheck --> |No| TypeCheck{"document_type == UNKNOWN<br/>or from_model?"}
TypeCheck --> |Yes| AddReason["Add 'unknown_type' or<br/>'low_confidence:documentType'"]
TypeCheck --> |No| RequiredFields["Check REQUIRED_FIELDS"]
AddReason --> RequiredFields
RequiredFields --> Stamps["_stamp_reasons(volumeInfo)"]
Stamps --> Spacing["Check uncertain_spacing for title/seriesCode"]
Spacing --> FieldLoop["For each field value"]
FieldLoop --> ValueEmpty{"Value empty?"}
ValueEmpty --> |Yes| ScoreEmpty["field_scores[name] = ''"]
ValueEmpty --> |No| Evidence["Get lineIds and rule"]
Evidence --> Scores["Collect OCR scores"]
Scores --> Worst{"worst < LOW_LINE_SCORE<br/>or uncertain?"}
Worst --> |Yes| MarkLow["field_scores[name]='low'<br/>reasons+='low_confidence:name'"]
Worst --> |No| Heuristic{"heuristic or worst < HIGH_LINE_SCORE?"}
Heuristic --> |Yes| MarkMedium["field_scores[name]='medium'"]
Heuristic --> |No| MarkHigh["field_scores[name]='high'"]
MarkLow --> NextField["Next field"]
MarkMedium --> NextField
MarkHigh --> NextField
ScoreEmpty --> NextField
NextField --> Aggregate["Aggregate overall confidence"]
Aggregate --> Dedup["Deduplicate reasons"]
Dedup --> End(["Return Assessment"])
```

**Diagram sources**
- [confidence.py:38-104](file://engine/confidence.py#L38-L104)
- [confidence.py:107-130](file://engine/confidence.py#L107-L130)

**Section sources**
- [confidence.py:38-104](file://engine/confidence.py#L38-L104)
- [confidence.py:107-130](file://engine/confidence.py#L107-L130)

### Human-Readable Reasons with facts_from
The facts_from helper translates internal reasons into plain-language notes:

- Blank cover: explains no printed text was recognized.
- Unknown type: states the cover did not match known types.
- Mean OCR confidence: reports number of lines and approximate mean confidence.
- Missing fields: explains which field could not be read.
- Spacing uncertainty: explains segmentation issues for specific fields.
- Model-derived type: warns that the type came from the trained classifier and must be checked.
- Incomplete volume stamps: indicates which mark is missing.
- Low-confidence fields: explains faint or heuristic evidence.

```mermaid
flowchart TD
Start(["facts_from Entry"]) --> Blank{"Lineset blank?"}
Blank --> |Yes| NoteBlank["Add note about blank/faded page"]
Blank --> |No| Unknown{"'unknown_type' in reasons?"}
Unknown --> |Yes| NoteUnknown["Add note about unknown type"]
Unknown --> |No| MeanScore{"lineset.mean_score > 0?"}
MeanScore --> |Yes| NoteMean["Add note about lines and mean confidence"]
MeanScore --> |No| LoopReasons["Iterate reasons"]
NoteUnknown --> LoopReasons
NoteMean --> LoopReasons
LoopReasons --> Kind{"Reason kind"}
Kind --> |field_missing| NoteMissing["Explain missing field"]
Kind --> |spacing_uncertain| NoteSpacing["Explain spacing issue"]
Kind --> |low_confidence:documentType| NoteModel["Warn about model-derived type"]
Kind --> |volume_stamp_incomplete| NoteStamp["Explain missing stamp mark"]
Kind --> |low_confidence| NoteField["Explain faint/heuristic evidence"]
NoteMissing --> Done(["Return facts"])
NoteSpacing --> Done
NoteModel --> Done
NoteStamp --> Done
NoteField --> Done
```

**Diagram sources**
- [confidence.py:133-163](file://engine/confidence.py#L133-L163)

**Section sources**
- [confidence.py:133-163](file://engine/confidence.py#L133-L163)

### Field-Level Scoring and Evidence
Field scoring depends on:

- OCR line scores: the minimum score among lines contributing to the field.
- Heuristic rules: project_label, contract_label, stamp_markers reduce confidence to medium even if OCR is strong.
- Spacing uncertainty: uncertain_spacing flags from extraction lower confidence to low.
- Empty values: recorded as empty string in field_scores.

Evidence is recorded by extraction via record(field_name, rule, line_ids). The assess function uses these line IDs to look up OCR scores from the LineSet.

```mermaid
classDiagram
class Assessment {
+string confidence
+string[] reasons
+dict~string,string~ field_scores
}
class Extraction {
+dict~string,string~ fields
+string|None bnd_id
+dict~string,dict~ evidence
+set~string~ uncertain_spacing
+record(field_name, rule, line_ids) void
}
class LineSet {
+TextLine[] lines
+float mean_score
+bool blank
+line(line_id) TextLine
}
class TextLine {
+int id
+string text
+float score
+tuple box
+float rotation
}
Assessment --> Extraction : "uses"
Assessment --> LineSet : "reads OCR scores"
LineSet --> TextLine : "contains"
```

**Diagram sources**
- [confidence.py:31-35](file://engine/confidence.py#L31-L35)
- [extract.py:130-163](file://engine/extract.py#L130-L163)
- [lineset.py:31-129](file://engine/lineset.py#L31-L129)

**Section sources**
- [extract.py:130-163](file://engine/extract.py#L130-L163)
- [lineset.py:31-129](file://engine/lineset.py#L31-L129)
- [confidence.py:75-104](file://engine/confidence.py#L75-L104)

### Classification Certainty and Review Workflow
Classification proceeds through:

- Rule matches on spaced text.
- Rule matches on squashed text for condensed capitals.
- Custom keyword matches from document schemas.
- Optional linear fallback classifier gated by decision score and margin.

When the result comes from the trained classifier, from_model is set to True. The assess function then adds a reason to force review, ensuring model guesses are never filed silently.

```mermaid
flowchart TD
Start(["classify Entry"]) --> Blank{"Lineset blank?"}
Blank --> |Yes| Unknown["Return UNKNOWN, 0.0, []"]
Blank --> |No| RulesSpaced["Match rules on spaced text"]
RulesSpaced --> FoundSpaced{"Match found?"}
FoundSpaced --> |Yes| ReturnSpaced["Return label, 0.99, line_ids"]
FoundSpaced --> |No| RulesSquashed["Match rules on squashed text"]
RulesSquashed --> FoundSquashed{"Match found?"}
FoundSquashed --> |Yes| ReturnSquashed["Return label, 0.97, line_ids"]
FoundSquashed --> |No| Custom["Custom keyword matches"]
Custom --> OneCustom{"Exactly one custom?"}
OneCustom --> |Yes| ReturnCustom["Return label, 0.85, line_ids"]
OneCustom --> |No| Fallback["Linear fallback classifier"]
Fallback --> Gate{"Decision score >= 0<br/>and margin >= MIN_MARGIN?"}
Gate --> |Yes| ReturnModel["Return label, logistic(margin), [], from_model=True"]
Gate --> |No| ReturnUnknown["Return UNKNOWN, 0.0, []"]
```

**Diagram sources**
- [classify.py:100-131](file://engine/classify.py#L100-L131)
- [classify.py:158-201](file://engine/classify.py#L158-L201)

**Section sources**
- [classify.py:100-131](file://engine/classify.py#L100-L131)
- [classify.py:158-201](file://engine/classify.py#L158-L201)

### Geometric Consistency and Spacing Uncertainty
Geometric consistency is captured by:

- Label adjacency: values are taken from the same line after a colon or the next line using geometry.
- Re-spacing: free-text values are segmented via lexicon; failure sets uncertain_spacing.
- Evidence links fields to specific line IDs, enabling per-field OCR score aggregation.

Uncertain spacing is propagated to assess, where it lowers field confidence to low and adds a spacing_uncertain reason.

**Section sources**
- [extract.py:405-449](file://engine/extract.py#L405-L449)
- [normalize.py:120-163](file://engine/normalize.py#L120-L163)
- [confidence.py:71-94](file://engine/confidence.py#L71-L94)

## Dependency Analysis
The confidence system depends on several modules:

- confidence.py depends on extract.Extraction and lineset.LineSet.
- pipeline.py imports classify, assess, facts_from, read_fields, LineSet, and schema.
- extract.py depends on lineset.TextLine and normalize functions.
- classify.py depends on lineset and normalize.squash.
- lineset.py provides geometry and OCR scores consumed by assess.
- normalize.py provides digit folding and re-spacing used by extract and indirectly by assess.

```mermaid
graph LR
Confidence["confidence.py"] --> Extract["extract.py"]
Confidence --> Lineset["lineset.py"]
Pipeline["pipeline.py"] --> Classify["classify.py"]
Pipeline --> Confidence
Pipeline --> Extract
Pipeline --> Lineset
Extract --> Normalize["normalize.py"]
Classify --> Normalize
Lineset --> Normalize
```

**Diagram sources**
- [confidence.py:14-20](file://engine/confidence.py#L14-L20)
- [pipeline.py:21-27](file://engine/pipeline.py#L21-L27)
- [extract.py:22-30](file://engine/extract.py#L22-L30)
- [classify.py:27-28](file://engine/classify.py#L27-L28)

**Section sources**
- [confidence.py:14-20](file://engine/confidence.py#L14-L20)
- [pipeline.py:21-27](file://engine/pipeline.py#L21-L27)
- [extract.py:22-30](file://engine/extract.py#L22-L30)
- [classify.py:27-28](file://engine/classify.py#L27-L28)

## Performance Considerations
- The pipeline performs a single pass over preprocessing, OCR, classification, extraction, and assessment. There is no second inference pass or remote retry path.
- LRU caching is used for the engine instance and lexicon loading to avoid repeated initialization costs.
- Field scoring aggregates only the minimal set of line IDs tied to each field, limiting per-field computation.
- Mean score and blank detection are O(n) over lines and are cheap relative to OCR.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and their indicators:

- Blank or faded pages:
  - Indicator: lineset.blank is True.
  - Outcome: confidence low, reasons include blank_cover, all fields low.
  - Action: verify image quality and preprocessing.

- Unknown document type:
  - Indicator: document_type is UNKNOWN.
  - Outcome: reason unknown_type added; overall confidence medium unless other reasons exist.
  - Action: check OCR quality and custom keywords.

- Model-derived classification:
  - Indicator: from_model is True.
  - Outcome: reason low_confidence:documentType added; forced review.
  - Action: confirm type against cover before filing.

- Faint text:
  - Indicator: worst line score < LOW_LINE_SCORE.
  - Outcome: field marked low, reason low_confidence:name.
  - Action: improve scan resolution or lighting.

- Spacing uncertainty:
  - Indicator: name in uncertain_spacing.
  - Outcome: field marked low, reason spacing_uncertain:name.
  - Action: expand lexicon or adjust normalization.

- Incomplete volume stamps:
  - Indicator: _stamp_reasons detects missing COA or ORIGINAL.
  - Outcome: reason volume_stamp_incomplete:COA or ORIGINAL.
  - Action: verify stamp presence on physical cover.

**Section sources**
- [confidence.py:49-104](file://engine/confidence.py#L49-L104)
- [confidence.py:107-130](file://engine/confidence.py#L107-L130)
- [test_pipeline.py:223-239](file://engine/tests/test_pipeline.py#L223-L239)

## Conclusion
The multi-factor confidence assessment system combines OCR quality, classification certainty, field completeness, and geometric consistency to produce a conservative, review-driven outcome. By capping overall confidence at medium and forcing review for model-derived types, the system avoids silent misfiling. Field-level scores and detailed reasons enable clerks to focus on the most likely errors while preserving extracted values for verification.

[No sources needed since this section summarizes without analyzing specific files]

## Appendices

### Confidence Thresholds and Parameters
- LOW_LINE_SCORE = 0.6: below this, field is low and flagged.
- HIGH_LINE_SCORE = 0.85: between LOW and HIGH, field is medium unless heuristic.
- REQUIRED_FIELDS = ("title",): missing title triggers a reason.
- HEURISTIC_RULES = {"project_label", "contract_label", "stamp_markers"}: heuristic rules cap field at medium.
- MIN_DECISION_SCORE = 0.0 and MIN_MARGIN = 0.35: gate for trained classifier fallback.

**Section sources**
- [confidence.py:21-28](file://engine/confidence.py#L21-L28)
- [classify.py:43-52](file://engine/classify.py#L43-L52)

### Examples of Confidence Calculation Scenarios
- High-quality cover with clear labels:
  - OCR scores above HIGH_LINE_SCORE, no heuristics, no spacing uncertainty, required fields present.
  - Field scores high; overall confidence medium due to policy cap.
  - No review reasons beyond normal operation.

- Faint text producing low OCR scores:
  - Worst line score below LOW_LINE_SCORE.
  - Field marked low; reason low_confidence:name added.
  - Overall confidence low.

- Model-derived classification:
  - from_model True.
  - Reason low_confidence:documentType added.
  - Forced review regardless of field scores.

- Spacing uncertainty on title:
  - uncertain_spacing includes title.
  - Field marked low; reason spacing_uncertain:title added.
  - Overall confidence low.

- Incomplete volume stamps:
  - Only COA or ORIGINAL detected.
  - Reason volume_stamp_incomplete:COA or ORIGINAL added.
  - Overall confidence medium or low depending on other factors.

**Section sources**
- [confidence.py:75-104](file://engine/confidence.py#L75-L104)
- [confidence.py:107-130](file://engine/confidence.py#L107-L130)
- [test_pipeline.py:223-239](file://engine/tests/test_pipeline.py#L223-L239)

### Interpreting Confidence Reasons
- blank_cover: page appears blank or faded.
- unknown_type: cover did not match known types.
- low_confidence:documentType: type came from trained classifier; verify manually.
- field_missing:title: required title absent.
- spacing_uncertain:title or seriesCode: segmentation failed; verify wording.
- low_confidence:<field>: faint or heuristic evidence; verify value.
- volume_stamp_incomplete:COA or ORIGINAL: missing stamp mark; verify physical cover.

**Section sources**
- [confidence.py:133-163](file://engine/confidence.py#L133-L163)

### Adjusting Assessment Parameters for Different Use Cases
- Stricter review:
  - Lower LOW_LINE_SCORE to flag more fields as low.
  - Expand HEURISTIC_RULES to include additional extraction rules.
  - Increase REQUIRED_FIELDS to include unitCode or seriesCode.

- More permissive filing:
  - Raise LOW_LINE_SCORE to tolerate lower OCR quality.
  - Remove heuristic flags for trusted layouts.
  - Ensure robust lexicon coverage to reduce spacing uncertainty.

- Tuning classification gates:
  - Adjust MIN_MARGIN to allow more model-derived classifications.
  - Update custom keywords in document schemas to reduce UNKNOWN outcomes.

**Section sources**
- [confidence.py:21-28](file://engine/confidence.py#L21-L28)
- [classify.py:43-52](file://engine/classify.py#L43-L52)
- [extract.py:123-128](file://engine/extract.py#L123-L128)