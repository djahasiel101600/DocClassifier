# Image Preprocessing Layer

<cite>
**Referenced Files in This Document**
- [preprocess.py](file://engine/preprocess.py)
- [pipeline.py](file://engine/pipeline.py)
- [paddle_engine.py](file://engine/paddle_engine.py)
- [normalize.py](file://engine/normalize.py)
- [README.md](file://README.md)
- [compose.yaml](file://compose.yaml)
- [Dockerfile.engine](file://Dockerfile.engine)
- [server.ts](file://server.ts)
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
This document explains the image preprocessing layer that converts raw image bytes into a standardized format suitable for OCR processing. The preprocessing stage is the first step of the six-layer pipeline and prepares images by decoding, honoring EXIF orientation, resizing to a bounded dimension, normalizing contrast, and converting to the channel layout expected by the OCR engine. It also documents error handling for corrupted inputs, performance characteristics, and common issues such as rotated images, low-quality scans, and different image formats.

## Project Structure
The preprocessing logic lives in the engine package and is invoked by the pipeline orchestrator before OCR inference. Configuration for dimensions and device selection flows from environment variables and container settings into both the preprocessing and OCR engine layers.

```mermaid
graph TB
A["Raw image bytes"] --> B["Preprocess<br/>decode, EXIF transpose, resize, contrast"]
B --> C["BGR uint8 NumPy array"]
C --> D["PaddleEngine.read()"]
D --> E["LineSet with text lines and geometry"]
E --> F["Classification, extraction, assessment"]
```

**Diagram sources**
- [preprocess.py:35-60](file://engine/preprocess.py#L35-L60)
- [pipeline.py:62-85](file://engine/pipeline.py#L62-L85)
- [paddle_engine.py:200-234](file://engine/paddle_engine.py#L200-L234)

**Section sources**
- [preprocess.py:1-61](file://engine/preprocess.py#L1-L61)
- [pipeline.py:1-164](file://engine/pipeline.py#L1-L164)

## Core Components
- Preprocessing function: decodes images, applies EXIF-based orientation correction, resizes using a long-side cap, enhances autocontrast and contrast, and returns a BGR uint8 NumPy array for the OCR detector.
- Dimension configuration: controlled by an environment variable with a default ceiling and a minimum floor to preserve accuracy.
- Pipeline integration: the pipeline calls preprocessing once per image and passes the resulting array to the OCR engine.

Key responsibilities:
- Input decoding and orientation normalization
- Memory-safe resizing
- Contrast enhancement tuned for OCR readability
- Output format conversion to the OCR engine’s expected buffer layout

**Section sources**
- [preprocess.py:22-60](file://engine/preprocess.py#L22-L60)
- [pipeline.py:62-85](file://engine/pipeline.py#L62-L85)

## Architecture Overview
The preprocessing layer sits between raw input and OCR inference. It ensures every image entering the OCR engine has consistent orientation, bounded resolution, and enhanced contrast. The OCR engine then consumes the preprocessed array and produces structured line data used by later stages.

```mermaid
sequenceDiagram
participant Client as "Client"
participant Pipeline as "Pipeline.process_image()"
participant Preprocess as "preprocess.preprocess()"
participant Engine as "PaddleEngine.read()"
participant Result as "LineSet"
Client->>Pipeline : "image_bytes"
Pipeline->>Preprocess : "preprocess(image_bytes)"
Preprocess-->>Pipeline : "BGR uint8 ndarray"
Pipeline->>Engine : "read(ndarray)"
Engine-->>Pipeline : "LineSet"
Pipeline-->>Client : "validated result payload"
```

**Diagram sources**
- [pipeline.py:62-85](file://engine/pipeline.py#L62-L85)
- [preprocess.py:35-60](file://engine/preprocess.py#L35-L60)
- [paddle_engine.py:200-234](file://engine/paddle_engine.py#L200-L234)

## Detailed Component Analysis

### Preprocessing Function
The preprocessing function performs these steps:
- Decode the image via Pillow and apply EXIF-based orientation correction.
- Convert to RGB to ensure a stable color space.
- Resize only if the longest side exceeds the configured maximum dimension, using high-quality resampling.
- Apply autocontrast with a small cutoff and a modest global contrast boost.
- Convert to a NumPy array and swap channels from RGB to BGR, forcing a contiguous copy for the detector.

```mermaid
flowchart TD
Start(["Start preprocess(image_bytes)"]) --> Open["Open BytesIO and decode image"]
Open --> Orientation["Apply EXIF transpose and convert to RGB"]
Orientation --> CheckSize{"Longest side > max_dimension?"}
CheckSize --> |Yes| Resize["thumbnail(limit, limit) with LANCZOS"]
CheckSize --> |No| Keep["Keep original size"]
Resize --> Enhance["Autocontrast(cutoff=1) + Contrast(1.15)"]
Keep --> Enhance
Enhance --> ToArray["Convert to uint8 NumPy array"]
ToArray --> ChannelSwap["RGB -> BGR and copy"]
ChannelSwap --> End(["Return BGR uint8 ndarray"])
```

**Diagram sources**
- [preprocess.py:35-60](file://engine/preprocess.py#L35-L60)

Input/output transformation examples:
- JPEG or PNG bytes with embedded EXIF rotation are decoded and corrected so text aligns upright before OCR.
- Large images are resized proportionally to keep the longest side at most the configured maximum dimension.
- Low-contrast scans receive autocontrast and a slight contrast boost to improve character separation.
- Output is always a BGR uint8 array regardless of input format.

Error handling for corrupted images:
- If decoding fails due to invalid or unreadable bytes, a descriptive value error is raised to signal a bad upload rather than failing downstream OCR.

Common preprocessing issues addressed:
- Rotated images: EXIF transpose corrects orientation; the OCR engine additionally reports page rotation when available.
- Low-quality scans: autocontrast and contrast enhancement improve legibility without over-sharpening.
- Different image formats: Pillow handles multiple formats; output is normalized to RGB and then BGR for the detector.

Configuration:
- Maximum dimension is read from an environment variable with a default ceiling and a minimum floor to avoid degrading accuracy.

**Section sources**
- [preprocess.py:22-60](file://engine/preprocess.py#L22-L60)

### Dimension Configuration
The maximum dimension controls how large the longest side can be after preprocessing. It is read from an environment variable, coerced to an integer, and clamped to a minimum floor. This prevents excessive memory use while preserving the resolution needed for accurate detection.

Environment and deployment:
- Default and bounds are enforced in code.
- Container configurations set defaults for maximum dimension and device selection.
- Server-side validation may clamp values within safe bounds before passing them to the engine.

**Section sources**
- [preprocess.py:26-32](file://engine/preprocess.py#L26-L32)
- [compose.yaml:18-20](file://compose.yaml#L18-L20)
- [compose.yaml:57-63](file://compose.yaml#L57-L63)
- [Dockerfile.engine:12-13](file://Dockerfile.engine#L12-L13)
- [server.ts:36-40](file://server.ts#L36-L40)

### Pipeline Integration
The pipeline orchestrates the full flow:
- Calls preprocessing once per image.
- Invokes the OCR engine’s read method with the preprocessed array.
- Builds a validated result payload including classification, extraction, confidence, and metadata.

Failure semantics:
- A failure during preprocessing indicates a real problem (for example, unreadable image bytes).
- Blank or faded covers are not failures; they produce low-confidence results with review reasons.

**Section sources**
- [pipeline.py:1-11](file://engine/pipeline.py#L1-L11)
- [pipeline.py:62-85](file://engine/pipeline.py#L62-L85)
- [pipeline.py:88-164](file://engine/pipeline.py#L88-L164)

### OCR Engine Interaction
The OCR engine receives the BGR uint8 array produced by preprocessing and returns structured line data. It supports document and textline orientation classification, which helps handle rotated pages and vertical labels.

Orientation handling:
- Document orientation classification is enabled by default.
- Textline orientation classification is enabled by default.
- Page rotation reported by the engine is included in the result metadata.

Contract robustness:
- The adapter defensively parses PaddleOCR result shapes and raises a named contract error if the response structure changes unexpectedly.

**Section sources**
- [paddle_engine.py:115-146](file://engine/paddle_engine.py#L115-L146)
- [paddle_engine.py:200-234](file://engine/paddle_engine.py#L200-L234)
- [paddle_engine.py:248-291](file://engine/paddle_engine.py#L248-L291)

### Post-OCR Text Normalization
Although not part of image preprocessing, text normalization complements it by correcting glyph confusions and restoring word gaps in recognized text. Digit folding targets zero-like characters inside digit runs, and lexicon-based segmentation recovers spacing in condensed all-caps strings.

Relevance to preprocessing:
- Good preprocessing improves recognition quality, reducing the burden on post-OCR normalization.
- Together, they yield more reliable field values for downstream classification and extraction.

**Section sources**
- [normalize.py:1-163](file://engine/normalize.py#L1-L163)

## Dependency Analysis
The preprocessing module depends on Pillow and NumPy at call time. It is imported by the pipeline and consumed by the OCR engine indirectly through the array it returns. Environment variables influence behavior across preprocessing and engine initialization.

```mermaid
graph LR
Preprocess["preprocess.py"] --> Pillow["Pillow"]
Preprocess --> NumPy["NumPy"]
Pipeline["pipeline.py"] --> Preprocess
Pipeline --> Engine["paddle_engine.py"]
Engine --> NumPy
Env["Environment Variables"] --> Preprocess
Env --> Engine
```

**Diagram sources**
- [preprocess.py:15-20](file://engine/preprocess.py#L15-L20)
- [preprocess.py:26-32](file://engine/preprocess.py#L26-L32)
- [pipeline.py:21-27](file://engine/pipeline.py#L21-L27)
- [paddle_engine.py:135-146](file://engine/paddle_engine.py#L135-L146)

**Section sources**
- [preprocess.py:15-32](file://engine/preprocess.py#L15-L32)
- [pipeline.py:21-27](file://engine/pipeline.py#L21-L27)
- [paddle_engine.py:135-146](file://engine/paddle_engine.py#L135-L146)

## Performance Considerations
- Resolution cap: The maximum dimension limits the longest side to reduce detection memory and latency. The default ceiling is chosen to maintain measured accuracy; lowering below a certain threshold can silently degrade field accuracy.
- Resampling quality: High-quality resampling is used during thumbnail resizing to preserve edge clarity important for OCR.
- Contrast enhancement: Autocontrast and a modest global contrast boost improve character separation without introducing artifacts.
- Engine optimization: MKLDNN can be enabled where supported to recover CPU speed; otherwise, the default path avoids executor errors on some builds.
- Lazy loading: The OCR engine defers model loading until first use to avoid startup cost for health checks.

Operational guidance:
- Tune ENGINE_MAX_DIMENSION based on workload and hardware constraints.
- Enable ENGINE_MKLDNN only on platforms where oneDNN is healthy.
- Monitor engine_ms and page_rotation in results to detect performance regressions or orientation anomalies.

**Section sources**
- [preprocess.py:3-12](file://engine/preprocess.py#L3-L12)
- [preprocess.py:26-32](file://engine/preprocess.py#L26-L32)
- [paddle_engine.py:135-146](file://engine/paddle_engine.py#L135-L146)
- [paddle_engine.py:169-177](file://engine/paddle_engine.py#L169-L177)
- [paddle_engine.py:186-196](file://engine/paddle_engine.py#L186-L196)

## Troubleshooting Guide
Common issues and resolutions:
- Corrupted or unreadable images: Preprocessing raises a clear error when decoding fails. Validate uploads and ensure valid image bytes reach the pipeline.
- Rotated images: EXIF transpose corrects orientation; the OCR engine also reports page rotation. If text remains upside down, verify EXIF metadata and consider enabling document orientation classification.
- Low-quality scans: Increase autocontrast cutoff or contrast enhancement cautiously. Ensure the maximum dimension is not too small, which can blur fine details.
- Format compatibility: Pillow supports many formats; if a format fails, convert to a standard format like PNG or JPEG upstream.
- Performance regressions: Check ENGINE_MAX_DIMENSION and ENGINE_MKLDNN settings. Review engine_ms in results and adjust dimension caps accordingly.

Validation and diagnostics:
- Use pipeline result fields such as confidence, reviewReasons, engine.ms, and pageRotation to diagnose preprocessing and OCR behavior.
- For contract mismatches from the OCR engine, inspect EngineContractError messages indicating unexpected result shapes.

**Section sources**
- [preprocess.py:44-48](file://engine/preprocess.py#L44-L48)
- [pipeline.py:7-10](file://engine/pipeline.py#L7-L10)
- [pipeline.py:115-141](file://engine/pipeline.py#L115-L141)
- [paddle_engine.py:33-48](file://engine/paddle_engine.py#L33-L48)
- [paddle_engine.py:248-291](file://engine/paddle_engine.py#L248-L291)

## Conclusion
The image preprocessing layer provides a robust, configurable foundation for OCR-ready images. It normalizes orientation, bounds resolution, enhances contrast, and outputs a consistent BGR uint8 array. Combined with the OCR engine’s orientation classification and the pipeline’s validation, it ensures reliable text recognition across varied inputs. Proper configuration of maximum dimension and optional MKLDNN acceleration balances accuracy and performance, while clear error handling and diagnostic fields aid troubleshooting.

[No sources needed since this section summarizes without analyzing specific files]