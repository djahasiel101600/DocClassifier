# Global Utilities and Helper Functions

<cite>
**Referenced Files in This Document**
- [types.ts](file://src/types.ts)
- [imageUtils.ts](file://src/lib/imageUtils.ts)
- [StatusIndicator.tsx](file://src/components/StatusIndicator.tsx)
- [BinderRegistryView.tsx](file://src/components/BinderRegistryView.tsx)
- [CirculationView.tsx](file://src/components/CirculationView.tsx)
- [AuditsView.tsx](file://src/components/AuditsView.tsx)
- [BinderDetailDrawer.tsx](file://src/components/BinderDetailDrawer.tsx)
- [QrScannerView.tsx](file://src/components/QrScannerView.tsx)
- [ReportsView.tsx](file://src/components/ReportsView.tsx)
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
This document explains the global utilities and helper functions that support multiple components across the application. It focuses on:
- TypeScript type definitions in src/types.ts, including Binder, CategoryItem, and LocationItem interfaces and their relationships.
- Image utility functions in src/lib/imageUtils.ts for OCR processing, file handling, image manipulation, QR code parsing, date formatting, overdue status calculation, and CSV export.
- Shared business logic such as isBinderOverdue and formatShortDateTime used by several UI components.

The goal is to make these shared utilities understandable for both technical and non-technical readers while providing precise references to the source files.

## Project Structure
The relevant global utilities live under src/types.ts and src/lib/imageUtils.ts. UI components import these helpers to display statuses, format dates, generate images, and export data.

```mermaid
graph TB
subgraph "Types"
T["src/types.ts"]
end
subgraph "Lib"
U["src/lib/imageUtils.ts"]
end
subgraph "Components"
C1["src/components/StatusIndicator.tsx"]
C2["src/components/BinderRegistryView.tsx"]
C3["src/components/CirculationView.tsx"]
C4["src/components/AuditsView.tsx"]
C5["src/components/BinderDetailDrawer.tsx"]
C6["src/components/QrScannerView.tsx"]
C7["src/components/ReportsView.tsx"]
end
T --> C1
T --> C2
T --> C3
T --> C4
T --> C5
T --> C6
T --> C7
U --> C1
U --> C2
U --> C3
U --> C4
U --> C5
U --> C6
U --> C7
```

**Diagram sources**
- [types.ts:1-281](file://src/types.ts#L1-L281)
- [imageUtils.ts:1-475](file://src/lib/imageUtils.ts#L1-L475)
- [StatusIndicator.tsx:1-21](file://src/components/StatusIndicator.tsx#L1-L21)
- [BinderRegistryView.tsx:100-110](file://src/components/BinderRegistryView.tsx#L100-L110)
- [CirculationView.tsx:30-35](file://src/components/CirculationView.tsx#L30-L35)
- [AuditsView.tsx:240-245](file://src/components/AuditsView.tsx#L240-L245)
- [BinderDetailDrawer.tsx:610-620](file://src/components/BinderDetailDrawer.tsx#L610-L620)
- [QrScannerView.tsx:400-410](file://src/components/QrScannerView.tsx#L400-L410)
- [ReportsView.tsx:140-150](file://src/components/ReportsView.tsx#L140-L150)

**Section sources**
- [types.ts:1-281](file://src/types.ts#L1-L281)
- [imageUtils.ts:1-475](file://src/lib/imageUtils.ts#L1-L475)

## Core Components
This section summarizes the core types and utilities that are reused throughout the app.

- Types (src/types.ts):
  - BinderStatus and CirculationAction define domain-specific enums.
  - LocationItem describes a physical storage location with optional counts.
  - CategoryItem describes a classification category with optional counts.
  - Binder aggregates binder metadata, OCR results, category/location links, circulation state, and timestamps.
  - Supporting types include OcrMetadataField, OcrDocumentSchema, OcrLine, OcrEngineInfo, OcrExtractionResult, ReservedSticker, DuplicateMatch, BatchStagedItem, AuditSummary, AuditItemRow, AuditDetail, and ReportsSummary.

- Utilities (src/lib/imageUtils.ts):
  - Image compression and capture for OCR and scanning workflows.
  - Sample cover generation and shelf card generation for printing or preview.
  - QR payload parsing and decoding from images.
  - Date formatting helper for consistent UI presentation.
  - Overdue status calculation for borrowed binders.
  - CSV download helper for exporting registry data.

These utilities are imported by multiple components to ensure consistent behavior and reduce duplication.

**Section sources**
- [types.ts:1-281](file://src/types.ts#L1-L281)
- [imageUtils.ts:1-475](file://src/lib/imageUtils.ts#L1-L475)

## Architecture Overview
The utilities form a thin layer between UI components and shared business rules. Types define contracts; imageUtils provides reusable operations for image processing, QR handling, date formatting, overdue checks, and CSV export.

```mermaid
classDiagram
class Binder {
+number id
+string binderCode
+string qrToken
+string title
+string unitCode
+string seriesCode
+string dateCoverage
+string volumeInfo
+string documentType
+number schemaVersion
+Record~string,string~ metadata
+OcrMetadataField[] metadataSchema
+string ocrRawText
+string coverImageUrl
+number categoryId
+string categoryName
+string categoryPrefix
+number locationId
+number homeLocationId
+string locationLabel
+string cabinet
+string shelf
+string zone
+string homeLocationLabel
+BinderStatus status
+string currentBorrower
+string borrowerDept
+string dueDate
+string notes
+string createdAt
+string updatedAt
}
class CategoryItem {
+number id
+string name
+string codePrefix
+string keywords
+string description
+number binderCount
+string createdAt
}
class LocationItem {
+number id
+string zone
+string cabinet
+string shelf
+number capacity
+string description
+number binderCount
+number availableCount
+string createdAt
}
Binder --> CategoryItem : "category reference"
Binder --> LocationItem : "current/home location reference"
```

**Diagram sources**
- [types.ts:12-32](file://src/types.ts#L12-L32)
- [types.ts:34-66](file://src/types.ts#L34-L66)

## Detailed Component Analysis

### TypeScript Type Definitions (src/types.ts)
Key interfaces and their relationships:
- BinderStatus and CirculationAction provide typed enumerations for binder lifecycle and movement actions.
- LocationItem models a physical location with optional computed counts for binder inventory.
- CategoryItem models a classification category with optional computed binder count.
- Binder ties together OCR metadata, category and location references, and circulation state. It includes fields like categoryId, categoryName, categoryPrefix, locationId, homeLocationId, locationLabel, cabinet, shelf, zone, homeLocationLabel, status, currentBorrower, borrowerDept, dueDate, and timestamps.
- OCR-related types (OcrMetadataField, OcrDocumentSchema, OcrLine, OcrEngineInfo, OcrExtractionResult) describe extraction outputs and evidence.
- Audit and reporting types (AuditSummary, AuditItemRow, AuditDetail, ReportsSummary) model audit workflows and summary reports.

Relationships:
- Binder references CategoryItem via categoryId and related label/prefix fields.
- Binder references LocationItem via locationId/homeLocationId and related labels/cabinet/shelf/zone fields.
- These relationships enable views to display rich context without duplicating normalization logic.

Complexity considerations:
- Binder is a composite object with many optional fields; consumers should guard against nulls when rendering.
- Optional counts (binderCount, availableCount) are denormalized for performance in list views.

**Section sources**
- [types.ts:1-281](file://src/types.ts#L1-L281)

### Image Utilities and OCR Helpers (src/lib/imageUtils.ts)
Functions and responsibilities:
- compressCoverImage(source, maxDimension, quality): Resizes and compresses an input File or Blob into a JPEG Data URL and base64 string, suitable for OCR pipelines and previews.
- captureVideoFrame(videoEl, quality): Captures a frame from a video element, scales it, and returns a compressed JPEG Data URL.
- generateSampleBinderCovers(): Generates sample binder cover images using canvas drawing for demonstration or testing.
- parseFolioQrPayload(raw): Parses Folio QR payloads into structured shapes for shelf or binder codes.
- decodeQrFromDataUrl(dataUrl): Decodes QR content from a Data URL using jsQR.
- playIntakeTone(kind): Plays audio feedback for intake events (success, shelf switch, warning).
- generateSampleStickeredCover(binderCode, qrToken, index): Draws a pre-printed QR sticker onto a sample binder cover.
- generateSampleShelfCardImage(locationId, cabinet, shelf): Generates a shelf card image with embedded QR.
- formatShortDateTime(iso): Normalizes ISO-like strings and formats them for short local display.
- isBinderOverdue(status, dueDate): Determines if a binder is overdue based on status and due date.
- downloadCsv(filename, headers, rows): Escapes cells and triggers a browser download of a CSV blob.

Processing flow for image compression:
```mermaid
flowchart TD
Start(["compressCoverImage Entry"]) --> Load["Load File/Blob into Image"]
Load --> Scale["Compute scale to fit max dimension"]
Scale --> Canvas["Create canvas and draw scaled image"]
Canvas --> Encode["Encode to JPEG Data URL"]
Encode --> Extract["Extract base64 and mimeType"]
Extract --> Return(["Return CompressedImage"])
```

**Diagram sources**
- [imageUtils.ts:12-47](file://src/lib/imageUtils.ts#L12-L47)

QR parsing flow:
```mermaid
flowchart TD
Start(["parseFolioQrPayload Entry"]) --> Clean["Trim raw payload"]
Clean --> ShelfCheck{"Matches SHELF pattern?"}
ShelfCheck --> |Yes| Shelf["Return shelf kind with locationId"]
ShelfCheck --> |No| BinderCheck{"Matches BND pattern?"}
BinderCheck --> |Yes| Binder["Return binder kind with code and token"]
BinderCheck --> |No| Generic["Return generic kind with value"]
```

**Diagram sources**
- [imageUtils.ts:217-233](file://src/lib/imageUtils.ts#L217-L233)

Overdue check flow:
```mermaid
flowchart TD
Start(["isBinderOverdue Entry"]) --> StatusCheck{"status === 'borrowed'?"}
StatusCheck --> |No| NotOverdue["Return false"]
StatusCheck --> |Yes| DueDateCheck{"dueDate present?"}
DueDateCheck --> |No| NotOverdue
DueDateCheck --> |Yes| Compare["Compare dueDate < today(Y-M-D)"]
Compare --> Result{"Due earlier than today?"}
Result --> |Yes| Overdue["Return true"]
Result --> |No| NotOverdue
```

**Diagram sources**
- [imageUtils.ts:452-456](file://src/lib/imageUtils.ts#L452-L456)

CSV export flow:
```mermaid
flowchart TD
Start(["downloadCsv Entry"]) --> Escape["Escape each cell"]
Escape --> Build["Build CSV lines"]
Build --> Blob["Create Blob with text/csv"]
Blob --> Url["Create Object URL"]
Url --> Click["Trigger anchor click"]
Click --> Revoke["Revoke Object URL"]
Revoke --> End(["Exit"])
```

**Diagram sources**
- [imageUtils.ts:458-474](file://src/lib/imageUtils.ts#L458-L474)

Usage in components:
- StatusIndicator uses isBinderOverdue to render overdue warnings.
- BinderRegistryView uses downloadCsv to export registry data.
- CirculationView uses isBinderOverdue to filter overdue items.
- AuditsView, BinderDetailDrawer, QrScannerView, and ReportsView use formatShortDateTime to display consistent timestamps.

**Section sources**
- [imageUtils.ts:1-475](file://src/lib/imageUtils.ts#L1-L475)
- [StatusIndicator.tsx:1-21](file://src/components/StatusIndicator.tsx#L1-L21)
- [BinderRegistryView.tsx:100-110](file://src/components/BinderRegistryView.tsx#L100-L110)
- [CirculationView.tsx:30-35](file://src/components/CirculationView.tsx#L30-L35)
- [AuditsView.tsx:240-245](file://src/components/AuditsView.tsx#L240-L245)
- [BinderDetailDrawer.tsx:610-620](file://src/components/BinderDetailDrawer.tsx#L610-L620)
- [QrScannerView.tsx:400-410](file://src/components/QrScannerView.tsx#L400-L410)
- [ReportsView.tsx:140-150](file://src/components/ReportsView.tsx#L140-L150)

## Dependency Analysis
The utilities have clear, low-coupling dependencies:
- imageUtils imports external libraries for QR detection and generation (jsqr, qrcode).
- Components depend on imageUtils for shared behaviors (overdue checks, date formatting, CSV export).
- Types are consumed by components and server-side code to maintain consistent contracts.

```mermaid
graph LR
A["src/types.ts"] --> B["src/components/StatusIndicator.tsx"]
A --> C["src/components/BinderRegistryView.tsx"]
A --> D["src/components/CirculationView.tsx"]
A --> E["src/components/AuditsView.tsx"]
A --> F["src/components/BinderDetailDrawer.tsx"]
A --> G["src/components/QrScannerView.tsx"]
A --> H["src/components/ReportsView.tsx"]
I["src/lib/imageUtils.ts"] --> B
I --> C
I --> D
I --> E
I --> F
I --> G
I --> H
```

**Diagram sources**
- [types.ts:1-281](file://src/types.ts#L1-L281)
- [imageUtils.ts:1-475](file://src/lib/imageUtils.ts#L1-L475)
- [StatusIndicator.tsx:1-21](file://src/components/StatusIndicator.tsx#L1-L21)
- [BinderRegistryView.tsx:100-110](file://src/components/BinderRegistryView.tsx#L100-L110)
- [CirculationView.tsx:30-35](file://src/components/CirculationView.tsx#L30-L35)
- [AuditsView.tsx:240-245](file://src/components/AuditsView.tsx#L240-L245)
- [BinderDetailDrawer.tsx:610-620](file://src/components/BinderDetailDrawer.tsx#L610-L620)
- [QrScannerView.tsx:400-410](file://src/components/QrScannerView.tsx#L400-L410)
- [ReportsView.tsx:140-150](file://src/components/ReportsView.tsx#L140-L150)

**Section sources**
- [types.ts:1-281](file://src/types.ts#L1-L281)
- [imageUtils.ts:1-475](file://src/lib/imageUtils.ts#L1-L475)

## Performance Considerations
- Image compression:
  - Scaling before encoding reduces memory usage and improves throughput.
  - Using JPEG with controlled quality balances size and readability for OCR.
- Canvas operations:
  - Avoid unnecessary redraws; reuse canvases where possible.
  - Ensure context availability and handle errors gracefully.
- QR decoding:
  - Decode only necessary frames; cache results when appropriate.
- Date formatting:
  - Normalize once per timestamp; avoid repeated parsing in tight loops.
- CSV export:
  - Escape cells efficiently; build strings in memory then create a single Blob.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- Canvas context unavailable:
  - Occurs when creating a canvas fails; ensure the environment supports canvas and handle errors early.
- Audio autoplay policy:
  - playIntakeTone catches exceptions to ignore blocked playback; no user action required.
- QR decode failures:
  - decodeQrFromDataUrl may return null if the image cannot be decoded; handle nulls in callers.
- Overdue calculation:
  - isBinderOverdue requires status 'borrowed' and a valid dueDate; missing values result in not overdue.
- CSV export:
  - downloadCsv escapes commas, quotes, and newlines; ensure headers and rows are correctly shaped.

**Section sources**
- [imageUtils.ts:30-47](file://src/lib/imageUtils.ts#L30-L47)
- [imageUtils.ts:255-298](file://src/lib/imageUtils.ts#L255-L298)
- [imageUtils.ts:235-253](file://src/lib/imageUtils.ts#L235-L253)
- [imageUtils.ts:452-456](file://src/lib/imageUtils.ts#L452-L456)
- [imageUtils.ts:458-474](file://src/lib/imageUtils.ts#L458-L474)

## Conclusion
The global utilities in src/types.ts and src/lib/imageUtils.ts provide a robust foundation for the application’s OCR workflow, image handling, QR parsing, date formatting, overdue status checks, and CSV export. By centralizing these concerns, components remain focused on presentation and interaction while sharing consistent business logic and data contracts.

[No sources needed since this section summarizes without analyzing specific files]