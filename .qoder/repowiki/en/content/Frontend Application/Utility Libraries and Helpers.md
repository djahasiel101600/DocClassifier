# Utility Libraries and Helpers

<cite>
**Referenced Files in This Document**
- [api.ts](file://src/lib/api.ts)
- [imageUtils.ts](file://src/lib/imageUtils.ts)
- [stagedQueueStorage.ts](file://src/lib/stagedQueueStorage.ts)
- [types.ts](file://src/types.ts)
- [BatchScannerView.tsx](file://src/components/BatchScannerView.tsx)
- [App.tsx](file://src/App.tsx)
- [server.ts](file://server.ts)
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
This document explains the frontend utility libraries that power binder cover intake, OCR processing, and batch operations:
- API client library for backend communication
- Image utilities for cover compression, QR handling, sample generation, overdue detection, and CSV export
- Staged queue storage for durable, browser-based batch operation management

It also shows how these utilities integrate with React components such as the Batch Scanner and App shell, including request/response patterns, error handling, configuration options, and practical usage examples.

## Project Structure
The utilities live under `src/lib` and are consumed by React components and server-side endpoints:
- `src/lib/api.ts`: Typed HTTP client wrapping fetch calls to `/api/*` endpoints.
- `src/lib/imageUtils.ts`: Browser image helpers, QR decoding/parsing, audio feedback, sample cover generation, overdue detection, and CSV download.
- `src/lib/stagedQueueStorage.ts`: IndexedDB-backed staged queue persistence with validation and write batching.
- `src/types.ts`: Shared TypeScript interfaces used by both utilities and UI components.
- `src/components/BatchScannerView.tsx`: Orchestrates camera capture, staging, OCR queueing, duplicate checks, and commit flows using all three utilities.
- `src/App.tsx`: Loads reference data through the API client.
- `server.ts`: Server-side handlers for cover images and OCR processing.
- `README.md`: Configuration variables and operational notes.

```mermaid
graph TB
subgraph "React UI"
BSV["BatchScannerView.tsx"]
APP["App.tsx"]
end
subgraph "Utility Libraries"
API["api.ts"]
IMG["imageUtils.ts"]
SQS["stagedQueueStorage.ts"]
TYPES["types.ts"]
end
subgraph "Backend"
SRV["server.ts"]
end
BSV --> API
BSV --> IMG
BSV --> SQS
APP --> API
API --> SRV
SQS --> TYPES
IMG --> TYPES
```

**Diagram sources**
- [BatchScannerView.tsx:20-35](file://src/components/BatchScannerView.tsx#L20-L35)
- [App.tsx:59-93](file://src/App.tsx#L59-L93)
- [api.ts:17-30](file://src/lib/api.ts#L17-L30)
- [imageUtils.ts:1-10](file://src/lib/imageUtils.ts#L1-L10)
- [stagedQueueStorage.ts:1-17](file://src/lib/stagedQueueStorage.ts#L1-L17)
- [server.ts:764-795](file://server.ts#L764-L795)

**Section sources**
- [BatchScannerView.tsx:20-35](file://src/components/BatchScannerView.tsx#L20-L35)
- [App.tsx:59-93](file://src/App.tsx#L59-L93)
- [api.ts:1-394](file://src/lib/api.ts#L1-L394)
- [imageUtils.ts:1-475](file://src/lib/imageUtils.ts#L1-L475)
- [stagedQueueStorage.ts:1-209](file://src/lib/stagedQueueStorage.ts#L1-L209)
- [types.ts:1-281](file://src/types.ts#L1-L281)
- [server.ts:764-795](file://server.ts#L764-L795)
- [README.md:209-226](file://README.md#L209-L226)

## Core Components
- API client (`api.ts`)
  - Centralized `request<T>()` helper sets JSON headers, parses responses, and throws on non-OK status.
  - Methods include engine config/warmup, OCR extraction, binder CRUD, circulation, categories/locations, audits, reports, stickers, and batch duplicate checking/committing.
  - Request/response types are aligned with `types.ts`.

- Image utilities (`imageUtils.ts`)
  - Compresses images to JPEG with configurable max dimension and quality.
  - Captures frames from `<video>` elements.
  - Generates sample covers, stickered covers, and shelf cards.
  - Decodes and parses QR payloads into structured kinds (shelf, binder, generic).
  - Provides audio feedback, short date formatting, overdue detection, and CSV download.

- Staged queue storage (`stagedQueueStorage.ts`)
  - Persists staged items and active queue metadata in IndexedDB.
  - Validates stored items against `BatchStagedItem` shape before restoring.
  - Batches writes and tracks pending QR tempId across sessions.

**Section sources**
- [api.ts:17-30](file://src/lib/api.ts#L17-L30)
- [api.ts:96-394](file://src/lib/api.ts#L96-L394)
- [imageUtils.ts:12-74](file://src/lib/imageUtils.ts#L12-L74)
- [imageUtils.ts:120-210](file://src/lib/imageUtils.ts#L120-L210)
- [imageUtils.ts:217-253](file://src/lib/imageUtils.ts#L217-L253)
- [imageUtils.ts:300-436](file://src/lib/imageUtils.ts#L300-L436)
- [imageUtils.ts:438-475](file://src/lib/imageUtils.ts#L438-L475)
- [stagedQueueStorage.ts:24-80](file://src/lib/stagedQueueStorage.ts#L24-L80)
- [stagedQueueStorage.ts:115-154](file://src/lib/stagedQueueStorage.ts#L115-L154)
- [stagedQueueStorage.ts:156-209](file://src/lib/stagedQueueStorage.ts#L156-L209)
- [types.ts:184-220](file://src/types.ts#L184-L220)

## Architecture Overview
The intake flow integrates camera/file input, image utilities, staged queue persistence, OCR via the API client, and batch commit.

```mermaid
sequenceDiagram
participant User as "User"
participant BSV as "BatchScannerView.tsx"
participant IMG as "imageUtils.ts"
participant SQS as "stagedQueueStorage.ts"
participant API as "api.ts"
participant SRV as "server.ts"
User->>BSV : Capture or upload cover
BSV->>IMG : compressCoverImage() / captureVideoFrame()
IMG-->>BSV : {dataUrl, base64, mimeType}
BSV->>SQS : saveStagedQueue(items, pendingQrTempId)
BSV->>API : extractCoverOcr(imageBase64, mimeType)
API->>SRV : POST /api/engine/process
SRV-->>API : OcrExtractionResult
API-->>BSV : OcrExtractionResult
BSV->>SQS : saveStagedQueue(updated items, pendingQrTempId)
User->>BSV : Commit batch
BSV->>API : checkBatchDuplicates(items)
API->>SRV : POST /api/binders/check-duplicates
SRV-->>API : matches
API-->>BSV : matches
BSV->>API : commitBatch(items, operatorName)
API->>SRV : POST /api/binders/batch
SRV-->>API : {count, binders}
API-->>BSV : {count, binders}
```

**Diagram sources**
- [BatchScannerView.tsx:520-551](file://src/components/BatchScannerView.tsx#L520-L551)
- [BatchScannerView.tsx:991-1074](file://src/components/BatchScannerView.tsx#L991-L1074)
- [BatchScannerView.tsx:1078-1104](file://src/components/BatchScannerView.tsx#L1078-L1104)
- [api.ts:185-190](file://src/lib/api.ts#L185-L190)
- [api.ts:207-248](file://src/lib/api.ts#L207-L248)
- [server.ts:764-795](file://server.ts#L764-L795)

## Detailed Component Analysis

### API Client Library
Responsibilities:
- Normalize requests with JSON content type and parse responses.
- Throw typed errors when responses are not OK.
- Provide strongly-typed methods for engine, OCR, binders, locations, categories, audits, reports, stickers, and batch operations.

Key behaviors:
- `request<T>()` centralizes header injection and error throwing.
- Query builders assemble URLSearchParams for filters and sorting.
- Training endpoints require an `x-training-token` header.

Usage example paths:
- Engine warmup and config: [api.ts:97-114](file://src/lib/api.ts#L97-L114)
- OCR extraction: [api.ts:185-190](file://src/lib/api.ts#L185-L190)
- Duplicate check and batch commit: [api.ts:207-248](file://src/lib/api.ts#L207-L248)
- Binder updates and circulation: [api.ts:250-296](file://src/lib/api.ts#L250-L296)
- Locations/categories/audits/reports: [api.ts:298-393](file://src/lib/api.ts#L298-L393)

Integration with React:
- `App.tsx` loads locations, categories, and binders via `api.getLocations`, `api.getCategories`, and `api.getBinders`.
- `BatchScannerView.tsx` uses `api.warmEngine`, `api.extractCoverOcr`, `api.reserveStickers`, `api.checkBatchDuplicates`, and `api.commitBatch`.

Error management:
- Non-OK responses throw a descriptive Error; callers wrap calls in try/catch and surface messages to users.

Configuration options:
- Engine concurrency is fetched at runtime and applied to the OCR worker loop.
- Training token is passed only to protected endpoints.

```mermaid
flowchart TD
Start(["Request Entry"]) --> BuildHeaders["Set Content-Type: application/json<br/>Merge provided headers"]
BuildHeaders --> Fetch["fetch(url, options)"]
Fetch --> Parse["Parse JSON body"]
Parse --> Ok{"res.ok?"}
Ok --> |No| ThrowErr["Throw Error(message)"]
Ok --> |Yes| ReturnData["Return parsed data as T"]
ThrowErr --> End(["Exit"])
ReturnData --> End
```

**Diagram sources**
- [api.ts:17-30](file://src/lib/api.ts#L17-L30)

**Section sources**
- [api.ts:17-30](file://src/lib/api.ts#L17-L30)
- [api.ts:96-394](file://src/lib/api.ts#L96-L394)
- [App.tsx:59-93](file://src/App.tsx#L59-L93)
- [BatchScannerView.tsx:273-315](file://src/components/BatchScannerView.tsx#L273-L315)
- [BatchScannerView.tsx:991-1074](file://src/components/BatchScannerView.tsx#L991-L1074)

### Image Utilities
Responsibilities:
- Compress uploaded images and video frames to JPEG with size limits.
- Generate sample binder covers, stickered covers, and shelf cards.
- Decode QR codes from images and parse Folio payloads.
- Provide audio feedback, date formatting, overdue detection, and CSV export.

Key functions:
- `compressCoverImage(source, maxDimension, quality)` returns `{ dataUrl, base64, mimeType }`.
- `captureVideoFrame(videoEl, quality)` captures and scales a frame.
- `generateSampleBinderCovers()` and `generateSampleStickeredCover(binderCode, qrToken, index)` produce printable covers.
- `generateSampleShelfCardImage(locationId, cabinet, shelf)` produces target shelf cards.
- `parseFolioQrPayload(raw)` returns structured payload with kind and fields.
- `decodeQrFromDataUrl(dataUrl)` decodes QR from a data URL.
- `playIntakeTone(kind)` plays success/shelf-switch/warning tones.
- `isBinderOverdue(status, dueDate)` determines overdue status.
- `downloadCsv(filename, headers, rows)` exports CSV files.

Usage example paths:
- Compression and frame capture: [imageUtils.ts:12-74](file://src/lib/imageUtils.ts#L12-L74)
- Sample cover generation: [imageUtils.ts:120-210](file://src/lib/imageUtils.ts#L120-L210)
- QR parsing and decoding: [imageUtils.ts:217-253](file://src/lib/imageUtils.ts#L217-L253)
- Stickered cover and shelf card generation: [imageUtils.ts:300-436](file://src/lib/imageUtils.ts#L300-L436)
- Overdue detection and CSV export: [imageUtils.ts:438-475](file://src/lib/imageUtils.ts#L438-L475)

Integration with React:
- `BatchScannerView.tsx` imports and uses compression, frame capture, sample generation, QR parsing, and audio feedback throughout capture and staging logic.

Error management:
- Canvas context unavailability throws errors.
- Image decode failures reject promises.
- Audio playback errors are caught and ignored to respect autoplay policies.

```mermaid
flowchart TD
Start(["Compress Cover"]) --> LoadImg["Load File/Blob into Image element"]
LoadImg --> Scale["Compute scale based on maxDimension"]
Scale --> Draw["Draw scaled image onto canvas"]
Draw --> Encode["toDataURL('image/jpeg', quality)"]
Encode --> Extract["Extract base64 portion"]
Extract --> Return["Return {dataUrl, base64, mimeType}"]
```

**Diagram sources**
- [imageUtils.ts:12-47](file://src/lib/imageUtils.ts#L12-L47)

**Section sources**
- [imageUtils.ts:12-74](file://src/lib/imageUtils.ts#L12-L74)
- [imageUtils.ts:120-210](file://src/lib/imageUtils.ts#L120-L210)
- [imageUtils.ts:217-253](file://src/lib/imageUtils.ts#L217-L253)
- [imageUtils.ts:300-436](file://src/lib/imageUtils.ts#L300-L436)
- [imageUtils.ts:438-475](file://src/lib/imageUtils.ts#L438-L475)
- [BatchScannerView.tsx:20-35](file://src/components/BatchScannerView.tsx#L20-L35)
- [BatchScannerView.tsx:776-835](file://src/components/BatchScannerView.tsx#L776-L835)

### Staged Queue Storage
Responsibilities:
- Persist staged items and active queue metadata in IndexedDB.
- Validate stored items against `BatchStagedItem` schema.
- Restore scanning state safely, converting in-progress scans back to queued.
- Track pending QR tempId across sessions.
- Batch writes efficiently and handle transactional errors.

Key functions:
- `loadStagedQueue()` reads items and metadata, validates, and returns `{ items, pendingQrTempId }`.
- `saveStagedQueue(items, pendingQrTempId)` queues a snapshot write and persists changes atomically.

Internal patterns:
- Database open with version upgrade and object store creation.
- Transaction wrappers for completion and error handling.
- In-memory Map cache for fast diffing between persisted and current items.
- Write serialization to avoid concurrent IndexedDB conflicts.

Usage example paths:
- Open database and stores: [stagedQueueStorage.ts:24-59](file://src/lib/stagedQueueStorage.ts#L24-L59)
- Validation helpers: [stagedQueueStorage.ts:82-113](file://src/lib/stagedQueueStorage.ts#L82-L113)
- Load queue: [stagedQueueStorage.ts:115-154](file://src/lib/stagedQueueStorage.ts#L115-L154)
- Save queue: [stagedQueueStorage.ts:156-209](file://src/lib/stagedQueueStorage.ts#L156-L209)

Integration with React:
- `BatchScannerView.tsx` hydrates the queue on mount and persists every update via `saveStagedQueue`.

Error management:
- Rejects if IndexedDB is unsupported, blocked, or transactions fail.
- Throws if stored data does not match expected schema.

```mermaid
flowchart TD
Start(["Save Staged Queue"]) --> Snapshot["Snapshot items array"]
Snapshot --> Diff["Diff against persisted Map"]
Diff --> Changed{"Any changed/removed/metadata change?"}
Changed --> |No| Skip["Skip write"]
Changed --> |Yes| Tx["Open readwrite transaction"]
Tx --> PutChanged["Put changed items"]
PutChanged --> DeleteRemoved["Delete removed items"]
DeleteRemoved --> UpdateMeta{"Metadata changed?"}
UpdateMeta --> |Yes| PutMeta["Put active queue metadata"]
UpdateMeta --> |No| AwaitTx["Await transaction completion"]
PutMeta --> AwaitTx
AwaitTx --> Cache["Update in-memory cache"]
Cache --> End(["Done"])
Skip --> End
```

**Diagram sources**
- [stagedQueueStorage.ts:156-209](file://src/lib/stagedQueueStorage.ts#L156-L209)

**Section sources**
- [stagedQueueStorage.ts:24-80](file://src/lib/stagedQueueStorage.ts#L24-L80)
- [stagedQueueStorage.ts:82-113](file://src/lib/stagedQueueStorage.ts#L82-L113)
- [stagedQueueStorage.ts:115-154](file://src/lib/stagedQueueStorage.ts#L115-L154)
- [stagedQueueStorage.ts:156-209](file://src/lib/stagedQueueStorage.ts#L156-L209)
- [BatchScannerView.tsx:241-258](file://src/components/BatchScannerView.tsx#L241-L258)
- [BatchScannerView.tsx:341-377](file://src/components/BatchScannerView.tsx#L341-L377)

## Dependency Analysis
- `BatchScannerView.tsx` depends on:
  - `api.ts` for engine config, warmup, OCR, stickers, duplicates, and commit.
  - `imageUtils.ts` for compression, frame capture, sample generation, QR parsing, and audio feedback.
  - `stagedQueueStorage.ts` for hydration and persistence.
  - `types.ts` for shared shapes like `BatchStagedItem`, `Binder`, `LocationItem`, `CategoryItem`.
- `App.tsx` depends on `api.ts` for reference data loading.
- `server.ts` implements `/api/engine/process` and cover image saving, validating MIME and size constraints.

```mermaid
graph LR
BSV["BatchScannerView.tsx"] --> API["api.ts"]
BSV --> IMG["imageUtils.ts"]
BSV --> SQS["stagedQueueStorage.ts"]
BSV --> TYPES["types.ts"]
APP["App.tsx"] --> API
API --> SRV["server.ts"]
```

**Diagram sources**
- [BatchScannerView.tsx:20-35](file://src/components/BatchScannerView.tsx#L20-L35)
- [App.tsx:59-93](file://src/App.tsx#L59-L93)
- [api.ts:1-394](file://src/lib/api.ts#L1-L394)
- [server.ts:764-795](file://server.ts#L764-L795)

**Section sources**
- [BatchScannerView.tsx:20-35](file://src/components/BatchScannerView.tsx#L20-L35)
- [App.tsx:59-93](file://src/App.tsx#L59-L93)
- [api.ts:1-394](file://src/lib/api.ts#L1-L394)
- [server.ts:764-795](file://server.ts#L764-L795)

## Performance Considerations
- OCR concurrency:
  - The client fetches engine concurrency from `/api/engine/config` and applies it to the OCR worker loop.
  - Workers release slots before updating queue state to keep UI responsive.
- Image compression:
  - Default max dimension is 1800px; quality defaults to 0.92. Adjust to balance bandwidth and recognition accuracy.
- IndexedDB writes:
  - Writes are batched and serialized to avoid concurrent transaction conflicts.
  - Only changed items and metadata differences trigger persistence.
- QR decoding:
  - Robust decoding tries multiple widths to improve reliability on large flatbed scans.
- Server-side validation:
  - Cover images are validated for MIME and size before processing.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- Camera unavailable:
  - Ensure browser permissions are granted; component surfaces a user-friendly message.
- OCR extraction failed:
  - Check network connectivity and engine availability; errors are surfaced per item.
- Staged queue restore failure:
  - If stored data is invalid, the queue cannot be restored; clear browser storage or reload.
- Storage blocked:
  - Another tab may hold the database lock; close other tabs or restart the app.
- Unsupported image format:
  - Server accepts JPEG, PNG, WebP; ensure client sends one of these MIME types.

**Section sources**
- [BatchScannerView.tsx:464-473](file://src/components/BatchScannerView.tsx#L464-L473)
- [BatchScannerView.tsx:1060-1071](file://src/components/BatchScannerView.tsx#L1060-L1071)
- [stagedQueueStorage.ts:24-59](file://src/lib/stagedQueueStorage.ts#L24-L59)
- [stagedQueueStorage.ts:132-134](file://src/lib/stagedQueueStorage.ts#L132-L134)
- [server.ts:156-178](file://server.ts#L156-L178)
- [server.ts:764-795](file://server.ts#L764-L795)

## Conclusion
These utilities provide a robust foundation for binder cover intake:
- The API client standardizes requests, responses, and error handling.
- Image utilities streamline compression, QR handling, sample generation, and user feedback.
- Staged queue storage ensures durability and consistency across sessions.
Together, they enable efficient, reliable batch operations integrated seamlessly with React components.

[No sources needed since this section summarizes without analyzing specific files]