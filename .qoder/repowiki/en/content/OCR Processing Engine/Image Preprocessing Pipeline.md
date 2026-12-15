# Image Preprocessing Pipeline

<cite>
**Referenced Files in This Document**
- [preprocess.py](file://engine/preprocess.py)
- [pipeline.py](file://engine/pipeline.py)
- [paddle_engine.py](file://engine/paddle_engine.py)
- [lineset.py](file://engine/lineset.py)
- [test_pipeline.py](file://engine/tests/test_pipeline.py)
- [ocr_bench.py](file://tools/ocr_bench.py)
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
This document explains the image preprocessing pipeline used before OCR processing. It covers format validation, size normalization, rotation correction, and quality enhancement steps. It also documents error handling for invalid images, performance optimization techniques, configuration options, troubleshooting guidance, and how preprocessing affects OCR accuracy.

The pipeline is intentionally small and deterministic: it decodes an uploaded image, corrects orientation, normalizes size, enhances contrast, and returns a contiguous BGR NumPy array ready for the OCR engine. The OCR engine then produces text lines with geometry and confidence, which are classified, extracted, assessed, and returned as a validated result.

## Project Structure
The preprocessing logic lives in the engine module and is consumed by the orchestration layer. The OCR adapter wraps PaddleOCR and reports page rotation information that flows into the final response. A benchmark script contains a similar preprocessing helper for external evaluation.

```mermaid
graph TB
Client["Client or Test"] --> Pipeline["process_image<br/>engine/pipeline.py"]
Pipeline --> Preprocess["preprocess<br/>engine/preprocess.py"]
Preprocess --> EngineRead["Engine.read<br/>engine/paddle_engine.py"]
EngineRead --> LineSet["LineSet.from_rows<br/>engine/lineset.py"]
Pipeline --> BuildResult["build_result<br/>engine/pipeline.py"]
BuildResult --> Response["DocumentResult payload"]
```

**Diagram sources**
- [pipeline.py:62-85](file://engine/pipeline.py#L62-L85)
- [preprocess.py:35-60](file://engine/preprocess.py#L35-L60)
- [paddle_engine.py:200-234](file://engine/paddle_engine.py#L200-L234)
- [lineset.py:132-174](file://engine/lineset.py#L132-L174)

**Section sources**
- [pipeline.py:1-164](file://engine/pipeline.py#L1-L164)
- [preprocess.py:1-61](file://engine/preprocess.py#L1-L61)
- [paddle_engine.py:1-292](file://engine/paddle_engine.py#L1-L292)
- [lineset.py:1-200](file://engine/lineset.py#L1-L200)

## Core Components
- Image preprocessing: validates input bytes, honors EXIF orientation, resizes to a bounded dimension, applies auto-contrast and slight contrast enhancement, and converts to a contiguous BGR NumPy array.
- Pipeline orchestration: calls preprocessing, reads through the OCR engine, builds a typed result, and includes engine metadata such as page rotation.
- OCR engine adapter: lazily loads PaddleOCR, performs inference, extracts recognized rows and page rotation, and raises named errors when the model cannot be loaded or the result shape changes.
- Line set container: groups recognized boxes into visual rows, computes aggregate signals, and exposes views used by classification and extraction.

Key responsibilities:
- Format validation and orientation correction occur during preprocessing.
- Size normalization is capped to protect memory and latency while preserving evaluated resolution.
- Quality enhancement improves readability without changing layout.
- Rotation correction is handled both at decode time (EXIF) and reported by the OCR engine’s document orientation classifier.

**Section sources**
- [preprocess.py:22-60](file://engine/preprocess.py#L22-L60)
- [pipeline.py:62-85](file://engine/pipeline.py#L62-L85)
- [paddle_engine.py:115-234](file://engine/paddle_engine.py#L115-L234)
- [lineset.py:31-174](file://engine/lineset.py#L31-L174)

## Architecture Overview
The preprocessing step is the first stage of a fixed sequence: preprocess → engine read → classify → extract → assess → validate. Errors from preprocessing are treated as client-side failures, while blank or low-quality pages become low-confidence results rather than hard failures.

```mermaid
sequenceDiagram
participant Caller as "Caller"
participant Pipeline as "process_image<br/>engine/pipeline.py"
participant Preprocess as "preprocess<br/>engine/preprocess.py"
participant Engine as "PaddleEngine.read<br/>engine/paddle_engine.py"
participant Lineset as "LineSet.from_rows<br/>engine/lineset.py"
participant Builder as "build_result<br/>engine/pipeline.py"
Caller->>Pipeline : "image_bytes"
Pipeline->>Preprocess : "preprocess(image_bytes)"
Preprocess-->>Pipeline : "BGR uint8 ndarray"
Pipeline->>Engine : "read(ndarray)"
Engine->>Lineset : "from_rows(rows, width, height, page_rotation)"
Lineset-->>Engine : "LineSet"
Engine-->>Pipeline : "LineSet"
Pipeline->>Builder : "build_result(LineSet, ...)"
Builder-->>Caller : "validated DocumentResult"
```

**Diagram sources**
- [pipeline.py:62-85](file://engine/pipeline.py#L62-L85)
- [pipeline.py:88-163](file://engine/pipeline.py#L88-L163)
- [preprocess.py:35-60](file://engine/preprocess.py#L35-L60)
- [paddle_engine.py:200-234](file://engine/paddle_engine.py#L200-L234)
- [lineset.py:132-174](file://engine/lineset.py#L132-L174)

## Detailed Component Analysis

### Image Preprocessing
The preprocessing function performs these steps:
- Decode the bytes using Pillow.
- Correct orientation using EXIF data.
- Convert to RGB.
- Resize if any side exceeds the configured maximum dimension.
- Apply auto-contrast with a small cutoff.
- Enhance contrast slightly.
- Convert to a contiguous BGR NumPy array.

Configuration:
- Maximum dimension is controlled by an environment variable and clamped to a minimum.
- Default and minimum values are defined in the module.

Error handling:
- Invalid or unreadable images raise a clear value error.

```mermaid
flowchart TD
Start(["Start preprocess"]) --> Open["Open BytesIO source"]
Open --> Orient["Apply EXIF transpose and convert to RGB"]
Orient --> CheckSize{"Any side > max_dimension?"}
CheckSize --> |Yes| Thumbnail["Resize with LANCZOS thumbnail"]
CheckSize --> |No| AutoContrast["Auto-contrast with cutoff"]
Thumbnail --> AutoContrast
AutoContrast --> ContrastEnhance["Enhance contrast by 1.15"]
ContrastEnhance --> ToArray["Convert to uint8 BGR array"]
ToArray --> End(["Return ndarray"])
```

**Diagram sources**
- [preprocess.py:22-60](file://engine/preprocess.py#L22-L60)

**Section sources**
- [preprocess.py:22-60](file://engine/preprocess.py#L22-L60)

### Size Normalization and Resolution Policy
- The default maximum dimension is 1600 pixels.
- The minimum enforced maximum dimension is 640 pixels.
- If the environment variable is invalid, the default is used.
- Resizing uses a high-quality resampling filter.
- The cap exists to bound detection memory and latency; going below the evaluated ceiling can reduce field accuracy.

Practical implications:
- Large scans are downscaled proportionally.
- Small images are not upscaled.
- The chosen ceiling balances CPU cost and recognition quality.

**Section sources**
- [preprocess.py:22-32](file://engine/preprocess.py#L22-L32)
- [preprocess.py:50-52](file://engine/preprocess.py#L50-L52)

### Rotation Correction
Two layers handle rotation:
- EXIF-based orientation correction happens during decoding.
- The OCR engine’s document orientation classifier reports page rotation, which is included in the final response.

The pipeline does not rotate the image itself; it relies on EXIF correction and records the engine-reported angle for downstream consumers.

**Section sources**
- [preprocess.py:44-46](file://engine/preprocess.py#L44-L46)
- [paddle_engine.py:210-234](file://engine/paddle_engine.py#L210-L234)
- [paddle_engine.py:282-291](file://engine/paddle_engine.py#L282-L291)
- [pipeline.py:130-139](file://engine/pipeline.py#L130-L139)

### Quality Enhancement
- Auto-contrast with a small cutoff reduces extreme histogram tails.
- Contrast enhancement is applied with a modest multiplier.
- These steps improve legibility without altering geometry or introducing artifacts.

**Section sources**
- [preprocess.py:54-55](file://engine/preprocess.py#L54-L55)

### Error Handling for Invalid Images
- If the image cannot be decoded or identified, preprocessing raises a value error.
- The pipeline treats this as a real failure, distinct from low-confidence results caused by faint or blank content.
- Tests assert that non-image bytes raise a value error.

**Section sources**
- [preprocess.py:44-48](file://engine/preprocess.py#L44-L48)
- [pipeline.py:62-85](file://engine/pipeline.py#L62-L85)
- [test_pipeline.py:338-340](file://engine/tests/test_pipeline.py#L338-L340)

### Relationship Between Preprocessing and OCR Accuracy
- The maximum dimension ceiling is tied to the resolution at which accuracy was measured.
- Reducing the ceiling below the evaluated threshold can silently degrade field accuracy.
- EXIF correction ensures proper orientation before detection.
- Contrast normalization helps the detector and recognizer separate text from background noise.
- Page rotation reported by the engine informs downstream UI and review workflows.

**Section sources**
- [preprocess.py:1-12](file://engine/preprocess.py#L1-L12)
- [paddle_engine.py:115-124](file://engine/paddle_engine.py#L115-L124)
- [paddle_engine.py:282-291](file://engine/paddle_engine.py#L282-L291)

### Configuration Examples
Common environment variables:
- ENGINE_MAX_DIMENSION: override the maximum dimension used for resizing.
- ENGINE_DEVICE: select device for the OCR engine.
- ENGINE_DET_MODEL / ENGINE_REC_MODEL: choose detection and recognition models.
- ENGINE_MKLDNN: enable oneDNN acceleration where supported.
- ENGINE_FAKE: use a fake engine for testing.
- ENGINE_FAKE_ROWS: path to fixture rows for the fake engine.

Benchmark usage:
- The benchmark script accepts a maximum dimension argument and applies the same preprocessing steps before sending images to an external service.

**Section sources**
- [preprocess.py:26-32](file://engine/preprocess.py#L26-L32)
- [paddle_engine.py:126-146](file://engine/paddle_engine.py#L126-L146)
- [paddle_engine.py:150-184](file://engine/paddle_engine.py#L150-L184)
- [ocr_bench.py:41-49](file://tools/ocr_bench.py#L41-L49)
- [ocr_bench.py:284-295](file://tools/ocr_bench.py#L284-L295)

### Best Practices for Input Images
- Provide correctly oriented images; EXIF orientation is honored.
- Avoid excessively large scans; the pipeline caps dimensions to balance memory and latency.
- Ensure reasonable contrast; the pipeline enhances contrast but cannot fix severely faded content.
- Prefer lossless or high-quality encodings; the decoder tolerates common formats but invalid bytes fail early.
- For evaluation, use the same maximum dimension as production to keep metrics comparable.

[No sources needed since this section provides general guidance]

## Dependency Analysis
The preprocessing module depends only on standard libraries and Pillow. It is consumed by the pipeline, which also imports classification, extraction, confidence assessment, schema validation, and the OCR engine. The OCR adapter depends on PaddleOCR and returns a LineSet that carries geometry and rotation.

```mermaid
graph LR
Preprocess["engine/preprocess.py"] --> Pipeline["engine/pipeline.py"]
Pipeline --> PaddleEngine["engine/paddle_engine.py"]
PaddleEngine --> LineSet["engine/lineset.py"]
Pipeline --> Schema["engine/schema.py"]
Pipeline --> Classify["engine/classify.py"]
Pipeline --> Extract["engine/extract.py"]
Pipeline --> Confidence["engine/confidence.py"]
```

**Diagram sources**
- [pipeline.py:21-27](file://engine/pipeline.py#L21-L27)
- [paddle_engine.py:23-24](file://engine/paddle_engine.py#L23-L24)
- [lineset.py:1-18](file://engine/lineset.py#L1-L18)

**Section sources**
- [pipeline.py:21-27](file://engine/pipeline.py#L21-L27)
- [paddle_engine.py:23-24](file://engine/paddle_engine.py#L23-L24)
- [lineset.py:1-18](file://engine/lineset.py#L1-L18)

## Performance Considerations
- Dimension capping bounds detection memory and latency on CPU hosts.
- High-quality resampling avoids aliasing during downscaling.
- Lazy loading defers PaddleOCR import and model materialization until needed.
- MKLDNN can be enabled where supported to recover CPU speed.
- The benchmark tool measures end-to-end latency and fidelity under consistent preprocessing.

Recommendations:
- Keep ENGINE_MAX_DIMENSION at or above the evaluated ceiling for stable accuracy.
- Use ENGINE_MKLDNN=1 only on environments where oneDNN is healthy.
- Warm the engine once per process to avoid repeated initialization costs.
- Reuse preprocessed arrays when batching multiple operations within a single request.

**Section sources**
- [preprocess.py:1-12](file://engine/preprocess.py#L1-L12)
- [paddle_engine.py:115-146](file://engine/paddle_engine.py#L115-L146)
- [paddle_engine.py:150-184](file://engine/paddle_engine.py#L150-L184)
- [ocr_bench.py:258-303](file://tools/ocr_bench.py#L258-L303)

## Troubleshooting Guide
Common issues and resolutions:
- Invalid image bytes: preprocessing raises a value error. Verify the upload and ensure the payload is a valid image.
- Low confidence or blank cover: not a preprocessing failure; check image clarity, lighting, and contrast.
- Unexpected page rotation: confirm EXIF orientation and inspect the engine-reported pageRotation in the response.
- Slow inference on CPU: consider enabling MKLDNN where supported and verify the device setting.
- Model load failures: check PaddleOCR installation and model names; the adapter surfaces detailed errors.

Debugging tips:
- Log the maximum dimension used and the original image size.
- Inspect engine.info for version, models, and device.
- Compare results with and without contrast enhancement to isolate quality effects.
- Use the fake engine to validate pipeline behavior without Paddle installed.

**Section sources**
- [preprocess.py:44-48](file://engine/preprocess.py#L44-L48)
- [paddle_engine.py:150-184](file://engine/paddle_engine.py#L150-L184)
- [paddle_engine.py:189-196](file://engine/paddle_engine.py#L189-L196)
- [pipeline.py:130-139](file://engine/pipeline.py#L130-L139)
- [test_pipeline.py:338-340](file://engine/tests/test_pipeline.py#L338-L340)

## Conclusion
The preprocessing pipeline is a focused, deterministic stage that validates input, corrects orientation, normalizes size, enhances contrast, and prepares a contiguous BGR array for OCR. Its configuration respects both performance and accuracy constraints. Combined with the OCR engine’s orientation reporting and the pipeline’s structured error handling, it provides a reliable foundation for classification and field extraction. Following the best practices and troubleshooting guidance here will help maintain high OCR accuracy and predictable performance across diverse inputs.

[No sources needed since this section summarizes without analyzing specific files]

## Appendices

### Preprocessing Transformations Summary
- Format validation: decode via Pillow; invalid bytes raise a value error.
- Orientation correction: apply EXIF transpose before conversion.
- Size normalization: resize if any side exceeds the configured maximum.
- Quality enhancement: auto-contrast followed by mild contrast enhancement.
- Output: contiguous BGR NumPy array for the OCR detector.

**Section sources**
- [preprocess.py:35-60](file://engine/preprocess.py#L35-L60)

### OCR Integration Notes
- The engine reads the preprocessed array and returns a LineSet with geometry and page rotation.
- Contract errors indicate unexpected PaddleOCR result shapes.
- Engine info includes name, version, models, and device.

**Section sources**
- [paddle_engine.py:200-234](file://engine/paddle_engine.py#L200-L234)
- [paddle_engine.py:248-269](file://engine/paddle_engine.py#L248-L269)
- [paddle_engine.py:189-196](file://engine/paddle_engine.py#L189-L196)