# Field Extraction Layer

<cite>
**Referenced Files in This Document**
- [extract.py](file://engine/extract.py)
- [normalize.py](file://engine/normalize.py)
- [lineset.py](file://engine/lineset.py)
- [confidence.py](file://engine/confidence.py)
- [schema.py](file://engine/schema.py)
- [pipeline.py](file://engine/pipeline.py)
- [server.ts](file://server.ts)
- [EngineView.tsx](file://src/components/EngineView.tsx)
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
This document explains the deterministic field extraction layer that identifies and extracts specific metadata fields from classified documents. It covers:
- The regex pattern matching system used to locate labels and values.
- How field position is detected using line geometry and label adjacency.
- Evidence collection for each extracted field, including source lines and rule identifiers.
- The FIELD_NAMES configuration and how it drives the output contract.
- Extraction patterns for different document types.
- Confidence scoring for individual fields and overall assessment.
- Guidance for custom field definitions, pattern debugging, and handling missing or ambiguous values.

The goal is to make the extraction logic understandable for both developers and reviewers who need to inspect why a value was chosen or flagged.

## Project Structure
The extraction layer lives primarily in the engine package and integrates with normalization, geometry, schema validation, confidence assessment, and the server-side metadata schema editor.

```mermaid
graph TB
A["engine/lineset.py<br/>Geometry-preserving text container"] --> B["engine/extract.py<br/>Deterministic field extraction"]
C["engine/normalize.py<br/>Digit folding, lexicon, re-spacing"] --> B
D["engine/confidence.py<br/>Per-field and overall confidence"] --> E["engine/pipeline.py<br/>Pipeline orchestration"]
B --> E
F["engine/schema.py<br/>Response contract"] --> E
G["server.ts<br/>Custom metadata schema validation"] --> H["src/components/EngineView.tsx<br/>Metadata schema UI"]
E --> I["API response<br/>DocumentResult"]
```

**Diagram sources**
- [lineset.py:1-200](file://engine/lineset.py#L1-L200)
- [extract.py:1-449](file://engine/extract.py#L1-L449)
- [normalize.py:1-163](file://engine/normalize.py#L1-L163)
- [confidence.py:1-164](file://engine/confidence.py#L1-L164)
- [pipeline.py:144-163](file://engine/pipeline.py#L144-L163)
- [schema.py:1-72](file://engine/schema.py#L1-L72)
- [server.ts:358-508](file://server.ts#L358-L508)
- [EngineView.tsx:67-1581](file://src/components/EngineView.tsx#L67-L1581)

**Section sources**
- [lineset.py:1-200](file://engine/lineset.py#L1-L200)
- [extract.py:1-449](file://engine/extract.py#L1-L449)
- [normalize.py:1-163](file://engine/normalize.py#L1-L163)
- [confidence.py:1-164](file://engine/confidence.py#L1-L164)
- [schema.py:1-72](file://engine/schema.py#L1-L72)
- [pipeline.py:144-163](file://engine/pipeline.py#L144-L163)
- [server.ts:358-508](file://server.ts#L358-L508)
- [EngineView.tsx:67-1581](file://src/components/EngineView.tsx#L67-L1581)

## Core Components
- Geometry container: Provides spaced and squashed text views, per-line scores, boxes, and helpers to map back to original lines.
- Deterministic extractor: Applies regex rules and label adjacency to extract title, unitCode, seriesCode, dateCoverage, and volumeInfo.
- Normalization utilities: Digit folding, marker detection, and free-text re-spacing via a lexicon.
- Confidence assessor: Computes per-field confidence and overall rating, plus human-readable reasons.
- Schema contract: Declares the exact fields returned by the pipeline.
- Pipeline integration: Orchestrates extraction, confidence assessment, and payload construction.
- Custom metadata schema: Server-side validation and UI for defining additional metadata fields beyond the built-in set.

Key responsibilities:
- Extract only what can be proven from printed text and geometry.
- Record evidence (source lines and rule names) for every field.
- Flag uncertain spacing and low-confidence evidence so clerks can review.
- Enforce strict output schema to prevent silent data loss.

**Section sources**
- [lineset.py:1-200](file://engine/lineset.py#L1-L200)
- [extract.py:1-449](file://engine/extract.py#L1-L449)
- [normalize.py:1-163](file://engine/normalize.py#L1-L163)
- [confidence.py:1-164](file://engine/confidence.py#L1-L164)
- [schema.py:1-72](file://engine/schema.py#L1-L72)
- [pipeline.py:144-163](file://engine/pipeline.py#L144-L163)

## Architecture Overview
The extraction layer consumes a LineSet of recognized OCR lines and produces an Extraction object with fields, evidence, and uncertainty flags. Confidence assessment then converts this into a final assessment with per-field scores and reasons.

```mermaid
sequenceDiagram
participant Input as "OCR Lines"
participant LS as "LineSet"
participant EX as "extract.read_fields"
participant NF as "normalize"
participant CF as "confidence.assess"
participant PL as "pipeline"
participant Resp as "DocumentResult"
Input->>LS : Build spaced/squashed views
LS-->>EX : spaced text + line ids
EX->>NF : fold_digits, load_lexicon, respace_value
EX->>EX : Apply regex patterns and label adjacency
EX-->>PL : Extraction(fields, evidence, uncertain_spacing)
PL->>CF : assess(extraction, lineset, document_type)
CF-->>PL : Assessment(confidence, reasons, field_scores)
PL->>Resp : Validate against schema and build payload
Resp-->>Input : Fields, confidence, evidence, lines
```

**Diagram sources**
- [lineset.py:1-200](file://engine/lineset.py#L1-L200)
- [extract.py:141-163](file://engine/extract.py#L141-L163)
- [normalize.py:45-163](file://engine/normalize.py#L45-L163)
- [confidence.py:38-104](file://engine/confidence.py#L38-L104)
- [pipeline.py:144-163](file://engine/pipeline.py#L144-L163)
- [schema.py:40-72](file://engine/schema.py#L40-L72)

## Detailed Component Analysis

### Regex Pattern Matching System
The extractor uses compiled regular expressions to match labels and values across the squashed and spaced text views. Patterns are designed to tolerate OCR artifacts such as lost spaces, digit confusions, and stamp markers.

Highlights:
- Date range patterns handle both spaced and dense formats produced by OCR.
- Fund and series code patterns tolerate glyph confusions within known codes.
- Contract and project name patterns allow one line break between label and value.
- Volume detail patterns capture single-volume or multi-part volume descriptors.
- File indicator extraction stops at known stop tokens and validates format length and characters.

Evidence mapping:
- Each successful match records the matched substring and maps it back to original line IDs through squashed text search.

Examples of key patterns:
- Date range: month, optional day start/end, year; also handles fused day ranges like “JANUARY1631 2026”.
- Fund code: closed set with normalized variants.
- Contract number: label on one line, value on next line with limited whitespace tolerance.
- Project name: labeled heading or adjacent geometry-based value.

**Section sources**
- [extract.py:34-127](file://engine/extract.py#L34-L127)
- [extract.py:169-232](file://engine/extract.py#L169-L232)
- [extract.py:234-337](file://engine/extract.py#L234-L337)
- [extract.py:343-399](file://engine/extract.py#L343-L399)

### Field Position Detection and Label Adjacency
Beyond regex, the extractor uses line geometry to find values associated with labels when they appear on the same line after a colon or on the following line(s). This avoids guessing where a captured string ends.

Mechanics:
- Labels are compared in squashed form so spacing differences do not matter.
- If a colon exists on the label line, the tail after the first colon is considered the value.
- Otherwise, up to three following lines are scanned for a non-label value.
- Heuristics reject lines that look like other labels (ending in NAME, NO, DESCRIPTION).

This approach improves robustness for forms where labels and values are separated by newlines or colons.

**Section sources**
- [extract.py:405-448](file://engine/extract.py#L405-L448)

### Evidence Collection
Every extracted field records:
- Rule identifier indicating which extraction path produced the value.
- List of original line IDs that contain the matched needle.

Evidence is used by confidence assessment to:
- Look up per-line recognition scores.
- Determine whether heuristic rules were involved.
- Flag uncertain spacing when free-text re-spacing could not fully segment words.

Evidence also supports UI highlighting and audit trails.

**Section sources**
- [extract.py:130-163](file://engine/extract.py#L130-L163)
- [extract.py:444-448](file://engine/extract.py#L444-L448)

### FIELD_NAMES Configuration and Output Contract
FIELD_NAMES defines the five core fields returned by extraction:
- title
- unitCode
- seriesCode
- dateCoverage
- volumeInfo

These names must match the DocumentResult schema. Any computed value not declared there fails loudly during validation, preventing silent drops.

The schema enforces:
- Exact field names and default empty strings.
- Confidence levels and reasons.
- Metadata and metadataSchema for custom fields.
- Engine and line evidence for review.

**Section sources**
- [extract.py:32-32](file://engine/extract.py#L32-L32)
- [schema.py:40-72](file://engine/schema.py#L40-L72)

### Extraction Patterns by Document Type
Different document types use different paths:
- Canonical titles are assigned directly for known types.
- Construction projects derive title from project name label, adjacent geometry, or heading pattern.
- Series code may come from fund stamps or contract numbers depending on type.
- Volume info includes file indicators, BND IDs, check ranges, and stamp markers.

Rules prioritize specificity and avoid false positives by rejecting generic folder labels and validating numeric ranges.

**Section sources**
- [extract.py:105-121](file://engine/extract.py#L105-L121)
- [extract.py:234-337](file://engine/extract.py#L234-L337)
- [extract.py:343-399](file://engine/extract.py#L343-L399)

### Confidence Scoring for Individual Fields
Confidence assessment evaluates:
- Blank covers.
- Unknown document type or model-derived classification.
- Missing required fields.
- Incomplete volume stamps.
- Uncertain spacing for title and seriesCode.
- Per-field worst line score and heuristic usage.

Scoring outcomes:
- Low: weak line score or uncertain spacing.
- Medium: heuristic rule or moderate line score.
- High: clean evidence and strong line score.

Overall confidence is capped at medium until blind-set calibration exists. Reasons include explicit notes about missing fields, spacing issues, and incomplete stamps.

**Section sources**
- [confidence.py:21-104](file://engine/confidence.py#L21-L104)
- [confidence.py:107-163](file://engine/confidence.py#L107-L163)

### Custom Field Definitions and Metadata Handling
Custom metadata fields are defined per document type and validated on the server. Constraints include:
- Up to 50 fields per type.
- Reserved keys cannot overlap with built-in fields.
- Keys must follow naming rules and be unique.
- Labels, help text, and options are validated.
- Types support text, date, number, boolean, and select.

The UI allows editing detection keywords and fields, with guidance text to steer clerks without asking the model to guess.

**Section sources**
- [server.ts:358-508](file://server.ts#L358-L508)
- [EngineView.tsx:67-1581](file://src/components/EngineView.tsx#L67-L1581)

## Dependency Analysis
Extraction depends on:
- LineSet for geometry-aware text views and line lookup.
- Normalize for digit folding, marker presence, and re-spacing.
- Confidence for assessment and facts generation.
- Schema for strict output validation.
- Pipeline for orchestration and payload assembly.

```mermaid
graph LR
LS["lineset.LineSet"] --> EX["extract.read_fields"]
NF["normalize.*"] --> EX
EX --> CF["confidence.assess"]
CF --> PL["pipeline.build_payload"]
SC["schema.DocumentResult"] --> PL
SV["server.validate_metadata"] --> UI["EngineView metadata UI"]
```

**Diagram sources**
- [lineset.py:1-200](file://engine/lineset.py#L1-L200)
- [extract.py:1-449](file://engine/extract.py#L1-L449)
- [normalize.py:1-163](file://engine/normalize.py#L1-L163)
- [confidence.py:1-164](file://engine/confidence.py#L1-L164)
- [pipeline.py:144-163](file://engine/pipeline.py#L144-L163)
- [schema.py:1-72](file://engine/schema.py#L1-L72)
- [server.ts:358-508](file://server.ts#L358-L508)
- [EngineView.tsx:67-1581](file://src/components/EngineView.tsx#L67-L1581)

**Section sources**
- [lineset.py:1-200](file://engine/lineset.py#L1-L200)
- [extract.py:1-449](file://engine/extract.py#L1-L449)
- [normalize.py:1-163](file://engine/normalize.py#L1-L163)
- [confidence.py:1-164](file://engine/confidence.py#L1-L164)
- [pipeline.py:144-163](file://engine/pipeline.py#L144-L163)
- [schema.py:1-72](file://engine/schema.py#L1-L72)
- [server.ts:358-508](file://server.ts#L358-L508)
- [EngineView.tsx:67-1581](file://src/components/EngineView.tsx#L67-L1581)

## Performance Considerations
- Regex compilation occurs once at module load; repeated matches are efficient.
- Squashed view reduces matching overhead by removing separators and normalizing case.
- Lexicon loading is cached to avoid repeated JSON parsing.
- Re-spacing uses dynamic programming with bounded word length to limit search space.
- Evidence mapping scans lines once per needle; keep needles concise to minimize work.
- Avoid overly broad patterns that scan large substrings; prefer anchored or tokenized patterns.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and remedies:
- Missing title: Ensure project name label or heading pattern matches; verify adjacent geometry detection.
- Ambiguous date range: Check for fused day ranges and ensure valid calendar ordering; if multiple periods exist, only one is accepted.
- Incorrect series code: Confirm fund stamp or contract label; normalize glyph confusions before lookup.
- Unit code not detected: Verify office stamp markers and priority order (SDN/DINAGAT before ASDI).
- Volume info incomplete: Check COA and ORIGINAL markers; FILE: COA should not duplicate COA stamp.
- Uncertain spacing: Review lexicon coverage; add missing words to improve segmentation.
- Low confidence: Inspect line scores and heuristic rules; strengthen patterns or improve OCR quality.

Debugging steps:
- Print evidence.lineIds and evidence.rule for the field in question.
- Inspect spaced and squashed text views for the cover.
- Validate regex matches against the squashed view.
- Add test fixtures for problematic covers and assert expected fields and reasons.

**Section sources**
- [extract.py:169-337](file://engine/extract.py#L169-L337)
- [confidence.py:38-104](file://engine/confidence.py#L38-L104)
- [normalize.py:45-163](file://engine/normalize.py#L45-L163)

## Conclusion
The field extraction layer combines precise regex matching with geometry-aware label adjacency to produce reliable, auditable metadata. Evidence recording and conservative confidence scoring ensure clerks receive clear signals when values are uncertain or incomplete. Strict schema enforcement and customizable metadata schemas provide a stable contract while allowing extension for specialized document types.

[No sources needed since this section summarizes without analyzing specific files]

## Appendices

### Example Custom Field Definition Workflow
- Define detection keywords for the document type.
- Add metadata fields with key, label, type, required flag, help text, and options.
- Validate constraints on the server (key uniqueness, reserved keys, type rules).
- Use the UI to edit fields and preview extraction guidance.

**Section sources**
- [server.ts:358-508](file://server.ts#L358-L508)
- [EngineView.tsx:67-1581](file://src/components/EngineView.tsx#L67-L1581)