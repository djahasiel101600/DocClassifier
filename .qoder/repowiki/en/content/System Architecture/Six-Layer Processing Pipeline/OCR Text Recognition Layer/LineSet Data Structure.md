# LineSet Data Structure

<cite>
**Referenced Files in This Document**
- [lineset.py](file://engine/lineset.py)
- [paddle_engine.py](file://engine/paddle_engine.py)
- [pipeline.py](file://engine/pipeline.py)
- [classify.py](file://engine/classify.py)
- [extract.py](file://engine/extract.py)
- [confidence.py](file://engine/confidence.py)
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

## Introduction
The `LineSet` data structure is the geometry-preserving representation of one OCR page. It carries each recognized text line, its confidence score, bounding box coordinates, and optional rotation metadata. Downstream classification, field extraction, and confidence assessment consume this structure so that rules can match both human-readable spaced text and a normalized squashed view while still being able to trace matches back to original lines.

This document explains:
- The `TextLine` and `LineSet` models.
- How raw OCR results are mapped into logical rows and reading order.
- Polygon handling for irregular text regions.
- Page rotation support.
- Filtering, sorting, and spatial reasoning.
- Integration with classification, extraction, and API output.
- Debugging coordinate issues and optimizing spatial queries.

## Project Structure
`LineSet` lives in the engine layer and is consumed by several downstream modules:

```mermaid
graph TB
Paddle["PaddleEngine.read()"] --> Lineset["LineSet.from_rows()"]
Lineset --> Classify["classify()"]
Lineset --> Extract["read_fields() / label_adjacent_value()"]
Lineset --> Confidence["assess() / facts_from()"]
Lineset --> Pipeline["build_result()"]
Pipeline --> Output["DocumentResult payload"]
```

**Diagram sources**
- [paddle_engine.py:200-234](file://engine/paddle_engine.py#L200-L234)
- [lineset.py:132-174](file://engine/lineset.py#L132-L174)
- [classify.py:100-131](file://engine/classify.py#L100-L131)
- [extract.py:405-449](file://engine/extract.py#L405-L449)
- [confidence.py:133-164](file://engine/confidence.py#L133-L164)
- [pipeline.py:88-164](file://engine/pipeline.py#L88-L164)

**Section sources**
- [lineset.py:1-200](file://engine/lineset.py#L1-L200)
- [paddle_engine.py:200-292](file://engine/paddle_engine.py#L200-L292)
- [pipeline.py:1-164](file://engine/pipeline.py#L1-L164)

## Core Components
- `TextLine`: Immutable record for one recognized text box. It includes an identifier, text content, confidence score, axis-aligned bounding box, and per-line rotation inherited from the page.
- `LineSet`: Ordered collection of `TextLine` objects for one page. It provides:
  - Spaced view: newline-separated text for human reading and rule matching.
  - Squashed view: uppercase alphanumeric string without separators plus a map back to line identifiers.
  - Aggregate signals: mean confidence, low-confidence share, blank-page detection.
  - Construction from raw rows: grouping into visual rows and left-to-right ordering.
  - Payload conversion: bounded, page-order-safe serialization.

Key responsibilities:
- Normalize and clean input text.
- Convert polygons or precomputed boxes into consistent bounding boxes.
- Group lines into visual rows using median height-based buckets.
- Preserve geometry through all downstream stages.

**Section sources**
- [lineset.py:31-179](file://engine/lineset.py#L31-L179)

## Architecture Overview
The OCR pipeline produces a `LineSet`, which becomes the single source of truth for text and geometry.

```mermaid
sequenceDiagram
participant Client as "Caller"
participant Pipeline as "pipeline.process_image()"
participant Engine as "PaddleEngine.read()"
participant Lineset as "LineSet.from_rows()"
participant Classify as "classify()"
participant Extract as "read_fields()"
participant Result as "build_result()"
Client->>Pipeline : image bytes
Pipeline->>Engine : read(image)
Engine-->>Pipeline : LineSet
Pipeline->>Classify : classify(lineset)
Classify-->>Pipeline : Classification
Pipeline->>Extract : read_fields(lineset, type)
Extract-->>Pipeline : Extraction
Pipeline->>Result : build_result(lineset, ...)
Result-->>Client : DocumentResult
```

**Diagram sources**
- [pipeline.py:62-164](file://engine/pipeline.py#L62-L164)
- [paddle_engine.py:200-234](file://engine/paddle_engine.py#L200-L234)
- [lineset.py:132-174](file://engine/lineset.py#L132-L174)
- [classify.py:100-131](file://engine/classify.py#L100-L131)
- [extract.py:1-449](file://engine/extract.py#L1-L449)

## Detailed Component Analysis

### TextLine Model
`TextLine` represents one recognized text region. Its fields include:
- Identifier: stable index assigned during construction.
- Text: cleaned, whitespace-normalized string.
- Score: confidence clamped between zero and one.
- Box: axis-aligned rectangle `(x0, y0, x1, y1)` in image coordinates.
- Rotation: page-level rotation propagated to every line.

Derived properties compute width and height from the box, ensuring at least one pixel. Serialization rounds scores and converts boxes to lists for safe payloads.

```mermaid
classDiagram
class TextLine {
+int id
+string text
+float score
+tuple~int,int,int,int~ box
+float rotation
+height() int
+width() int
+as_dict() dict
}
```

**Diagram sources**
- [lineset.py:31-57](file://engine/lineset.py#L31-L57)

**Section sources**
- [lineset.py:31-57](file://engine/lineset.py#L31-L57)

### LineSet Model
`LineSet` holds ordered lines and page metadata. It exposes:
- `spaced`: newline-joined text for readability and pattern matching.
- `squashed`: uppercase alphanumeric-only string with `_squash_map` mapping each character position back to a line id.
- `line_for_squash_index(index)`: resolves a squashed character index to its owning line.
- `line(line_id)`: lookup by identifier.
- Aggregates: `mean_score`, `low_share`, `blank`.
- Construction: `from_rows(rows, width, height, page_rotation)`.
- Serialization: `to_dicts(limit=80)`.

Construction logic:
- Unpacks `(text, score, polygon)` tuples.
- Cleans text and discards empty entries or missing polygons.
- Normalizes polygons to `(x0, y0, x1, y1)`.
- Groups by visual row using median height bucketing.
- Sorts within rows by horizontal position.
- Assigns sequential ids and clamps scores.

```mermaid
flowchart TD
Start(["from_rows(rows)"]) --> Unpack["Unpack (text, score, polygon)"]
Unpack --> Clean{"Cleaned text<br/>and polygon present?"}
Clean --> |No| Skip["Skip entry"]
Clean --> |Yes| Bounds["Compute (x0,y0,x1,y1)"]
Bounds --> Prepare["Prepare (y0, x0, height, text, score, box)"]
Prepare --> More{"More rows?"}
More --> |Yes| Unpack
More --> |No| Empty{"Any prepared items?"}
Empty --> |No| ReturnEmpty["Return empty LineSet"]
Empty --> |Yes| Bucket["Bucket by median height * fraction"]
Bucket --> Sort["Sort by row bucket then x0"]
Sort --> Build["Create TextLine entries"]
Build --> Rebuild["Rebuild squashed view"]
Rebuild --> Return["Return LineSet"]
```

**Diagram sources**
- [lineset.py:132-174](file://engine/lineset.py#L132-L174)
- [lineset.py:182-200](file://engine/lineset.py#L182-L200)

**Section sources**
- [lineset.py:59-179](file://engine/lineset.py#L59-L179)

### Coordinate Mapping and Polygon Handling
Coordinate mapping converts flexible polygon inputs into consistent axis-aligned boxes:
- If the first element is a list or tuple, treat it as a corner polygon and compute min/max x/y.
- Otherwise, interpret the first four values as `(x0, y0, x1, y1)` and normalize them.

This supports both PP-OCR corner polygons and precomputed rectangles. Bounding boxes are used for:
- Visual row grouping via vertical positions.
- Left-to-right ordering within rows.
- Width and height calculations.
- Spatial reasoning in downstream extraction.

```mermaid
flowchart TD
Input["polygon input"] --> TypeCheck{"First element is list/tuple?"}
TypeCheck --> |Yes| Corners["Collect xs and ys"]
Corners --> MinMax["min(xs), min(ys), max(xs), max(ys)"]
TypeCheck --> |No| Tuple["Read first four values"]
Tuple --> Normalize["Normalize to (x0,y0,x1,y1)"]
MinMax --> Output["Box (x0,y0,x1,y1)"]
Normalize --> Output
```

**Diagram sources**
- [lineset.py:189-200](file://engine/lineset.py#L189-L200)

**Section sources**
- [lineset.py:182-200](file://engine/lineset.py#L182-L200)

### Page Rotation Support
Page rotation is extracted from the OCR result payload when available. It is stored on the `LineSet` and propagated to every `TextLine`. The pipeline includes rotation in the engine metadata of the final response.

```mermaid
sequenceDiagram
participant Engine as "PaddleEngine.read()"
participant Payload as "_payload(result)"
participant Rotation as "_page_rotation(payload)"
participant Lineset as "LineSet.from_rows(..., page_rotation)"
participant Pipeline as "build_result()"
Engine->>Payload : extract rec_texts/rec_scores/rec_polys
Engine->>Rotation : detect angle
Rotation-->>Engine : page_rotation
Engine->>Lineset : construct with page_rotation
Lineset-->>Pipeline : include page_rotation in metadata
```

**Diagram sources**
- [paddle_engine.py:248-292](file://engine/paddle_engine.py#L248-L292)
- [lineset.py:132-174](file://engine/lineset.py#L132-L174)
- [pipeline.py:115-164](file://engine/pipeline.py#L115-L164)

**Section sources**
- [paddle_engine.py:248-292](file://engine/paddle_engine.py#L248-L292)
- [lineset.py:132-174](file://engine/lineset.py#L132-L174)
- [pipeline.py:115-164](file://engine/pipeline.py#L115-L164)

### Filtering, Sorting, and Spatial Relationships
Filtering and sorting are primarily handled during construction:
- Rows are grouped into visual rows based on median height multiplied by a fixed fraction.
- Within each row, lines are sorted by horizontal position.
- IDs are assigned sequentially after sorting.

Downstream modules use these guarantees:
- Classification matches against `spaced` and `squashed` views and maps matches back to line ids.
- Extraction uses `label_adjacent_value` to find values either on the same line after a colon or on the next line(s).
- Confidence reporting uses aggregate metrics like mean score and blank detection.

```mermaid
flowchart TD
Rows["Raw rows"] --> Group["Group by visual row"]
Group --> Order["Order left-to-right within row"]
Order --> Ids["Assign sequential ids"]
Ids --> Views["Expose spaced/squashed views"]
Views --> Classify["classify()"]
Views --> Extract["label_adjacent_value()"]
Views --> Confidence["assess() / facts_from()"]
```

**Diagram sources**
- [lineset.py:132-174](file://engine/lineset.py#L132-L174)
- [classify.py:100-131](file://engine/classify.py#L100-L131)
- [extract.py:405-449](file://engine/extract.py#L405-L449)
- [confidence.py:133-164](file://engine/confidence.py#L133-L164)

**Section sources**
- [lineset.py:132-174](file://engine/lineset.py#L132-L174)
- [classify.py:100-131](file://engine/classify.py#L100-L131)
- [extract.py:405-449](file://engine/extract.py#L405-L449)
- [confidence.py:133-164](file://engine/confidence.py#L133-L164)

### Integration with Downstream Processing
- Classification consumes `spaced` and `squashed` views and returns matched line ids.
- Field extraction reads labels and adjacent values using geometry-aware adjacency checks.
- Confidence assessment summarizes evidence and generates clerk-readable reasons.
- Pipeline builds the final payload including raw text, confidence, review reasons, and serialized lines.

```mermaid
graph LR
LS["LineSet"] --> C["classify()"]
LS --> E["read_fields()"]
LS --> A["assess()"]
C --> P["build_result()"]
E --> P
A --> P
P --> D["DocumentResult"]
```

**Diagram sources**
- [classify.py:100-131](file://engine/classify.py#L100-L131)
- [extract.py:1-449](file://engine/extract.py#L1-L449)
- [confidence.py:133-164](file://engine/confidence.py#L133-L164)
- [pipeline.py:88-164](file://engine/pipeline.py#L88-L164)

**Section sources**
- [classify.py:100-131](file://engine/classify.py#L100-L131)
- [extract.py:1-449](file://engine/extract.py#L1-L449)
- [confidence.py:133-164](file://engine/confidence.py#L133-L164)
- [pipeline.py:88-164](file://engine/pipeline.py#L88-L164)

## Dependency Analysis
`LineSet` depends on:
- Python standard library utilities for statistics and dataclasses.
- Raw OCR rows shaped as `(text, score, polygon)`.

It is depended upon by:
- `PaddleEngine`, which constructs `LineSet` from OCR results.
- `classify`, which uses `spaced` and `squashed` views and line id mapping.
- `extract`, which performs geometry-aware label-value adjacency.
- `confidence`, which aggregates scores and generates facts.
- `pipeline`, which serializes lines and includes page metadata.

```mermaid
graph TB
L["lineset.py"] --> Paddle["paddle_engine.py"]
L --> Classify["classify.py"]
L --> Extract["extract.py"]
L --> Confidence["confidence.py"]
L --> Pipeline["pipeline.py"]
```

**Diagram sources**
- [lineset.py:1-200](file://engine/lineset.py#L1-L200)
- [paddle_engine.py:200-292](file://engine/paddle_engine.py#L200-L292)
- [classify.py:100-222](file://engine/classify.py#L100-L222)
- [extract.py:1-449](file://engine/extract.py#L1-L449)
- [confidence.py:133-164](file://engine/confidence.py#L133-L164)
- [pipeline.py:88-164](file://engine/pipeline.py#L88-L164)

**Section sources**
- [lineset.py:1-200](file://engine/lineset.py#L1-L200)
- [paddle_engine.py:200-292](file://engine/paddle_engine.py#L200-L292)
- [classify.py:100-222](file://engine/classify.py#L100-L222)
- [extract.py:1-449](file://engine/extract.py#L1-L449)
- [confidence.py:133-164](file://engine/confidence.py#L133-L164)
- [pipeline.py:88-164](file://engine/pipeline.py#L88-L164)

## Performance Considerations
- Row grouping uses median height and a fixed fraction; this is O(n log n) due to sorting.
- Squashed view rebuild scans all characters once; it is O(total characters).
- `to_dicts` sorts by text length and then by id; it is O(n log n) with a configurable limit.
- Polygon normalization is linear in the number of points per polygon.
- For large pages, prefer limiting serialized output via `to_dicts(limit)` and avoid repeated full scans.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common coordinate and layout issues:
- Missing or malformed polygons: `_bounds` returns `(0,0,0,0)` when no polygon is provided; such entries are skipped during construction.
- Irregular polygons: corner polygons are converted to axis-aligned boxes; ensure corners are correctly ordered.
- Row grouping sensitivity: median height bucketing groups lines visually; unusual font sizes or overlapping lines may affect grouping.
- Rotation propagation: verify that `_page_rotation` extracts a numeric angle; otherwise, rotation remains zero.
- Blank pages: `blank` returns true when there is no text or all recognized text has very low confidence.

Debugging steps:
- Inspect `spaced` and `squashed` views to confirm text normalization.
- Use `to_dicts(limit)` to inspect serialized lines and bounding boxes.
- Check `mean_score` and `low_share` to assess recognition quality.
- Validate page rotation in the pipeline’s engine metadata.
- Use tests that construct `LineSet` from known rows to reproduce issues deterministically.

**Section sources**
- [lineset.py:120-179](file://engine/lineset.py#L120-L179)
- [lineset.py:189-200](file://engine/lineset.py#L189-L200)
- [paddle_engine.py:248-292](file://engine/paddle_engine.py#L248-L292)
- [test_pipeline.py:60-120](file://engine/tests/test_pipeline.py#L60-L120)

## Conclusion
`LineSet` centralizes OCR output geometry and text, enabling robust classification, extraction, and confidence assessment. By preserving bounding boxes, rotation, and reliable row ordering, it allows downstream rules to operate on both readable and normalized text while tracing matches back to original lines. Proper polygon handling, careful row grouping, and clear aggregation signals make it suitable for debugging coordinate issues and optimizing spatial queries across diverse document layouts.

[No sources needed since this section summarizes without analyzing specific files]