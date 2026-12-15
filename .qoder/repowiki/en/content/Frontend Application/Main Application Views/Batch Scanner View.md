# Batch Scanner View

<cite>
**Referenced Files in This Document**
- [BatchScannerView.tsx](file://src/components/BatchScannerView.tsx)
- [api.ts](file://src/lib/api.ts)
- [imageUtils.ts](file://src/lib/imageUtils.ts)
- [stagedQueueStorage.ts](file://src/lib/stagedQueueStorage.ts)
- [listQuery.ts](file://src/lib/listQuery.ts)
- [ListControls.tsx](file://src/components/ListControls.tsx)
- [server.ts](file://server.ts)
- [api.py](file://engine/api.py)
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
The Batch Scanner View is the intake surface for scanning, staging, and committing binder cover images into the archive system. It supports two intake modes:

- Standard mode: upload multiple images or capture frames manually from a camera.
- Hands-Free mode: continuously capture full covers when motion settles, then optionally link a pre-printed QR sticker to each cover.

It manages a local queue of staged items, performs OCR against a backend engine, tracks progress, detects duplicates, and commits successful results to the database through the Express server. Real-time feedback includes status chips, phase banners, audio cues, and persistent browser storage so work survives page reloads.

A render-only filtering and sorting layer now separates what the operator sees from the actual data operations. Queue tabs, search text, and sort direction affect only `displayedQueue`. Commit, duplicate checking, persistence, and worker dispatch always read the canonical `queue` array.

## Project Structure
The component lives under `src/components` and depends on shared client libraries and the backend API layer. The OCR pipeline crosses three layers:

- React UI: `BatchScannerView.tsx`
- Client API wrapper: `src/lib/api.ts`
- Image utilities: `src/lib/imageUtils.ts`
- Staged queue persistence: `src/lib/stagedQueueStorage.ts`
- List query helpers: `src/lib/listQuery.ts`
- Shared list controls: `src/components/ListControls.tsx`
- Express server: `server.ts`
- Python OCR engine: `engine/api.py`

```mermaid
graph TB
subgraph "Browser"
BSV["BatchScannerView.tsx"]
LIB_API["lib/api.ts"]
IMG["lib/imageUtils.ts"]
QUEUE_STORAGE["lib/stagedQueueStorage.ts"]
LIST_QUERY["lib/listQuery.ts"]
LIST_CONTROLS["components/ListControls.tsx"]
end
subgraph "Node Server"
SRV["server.ts"]
end
subgraph "OCR Engine"
PYAPI["engine/api.py"]
end
BSV --> LIB_API
BSV --> IMG
BSV --> QUEUE_STORAGE
BSV --> LIST_QUERY
BSV --> LIST_CONTROLS
LIB_API --> SRV
SRV --> PYAPI
```

**Diagram sources**
- [BatchScannerView.tsx:1-46](file://src/components/BatchScannerView.tsx#L1-L46)
- [api.ts:96-190](file://src/lib/api.ts#L96-L190)
- [imageUtils.ts:12-74](file://src/lib/imageUtils.ts#L12-L74)
- [server.ts:510-524](file://server.ts#L510-L524)
- [api.py:24-90](file://engine/api.py#L24-L90)

**Section sources**
- [BatchScannerView.tsx:1-46](file://src/components/BatchScannerView.tsx#L1-L46)
- [api.ts:1-394](file://src/lib/api.ts#L1-L394)
- [imageUtils.ts:1-475](file://src/lib/imageUtils.ts#L1-L475)
- [server.ts:1-800](file://server.ts#L1-L800)
- [api.py:1-126](file://engine/api.py#L1-L126)

## Core Components
- Batch Scanner View component
  - Manages intake mode, camera lifecycle, auto-shutter state machine, queue persistence, duplicate detection, OCR concurrency, batch commit, and render-only queue filtering/sorting.
- Client API module
  - Encapsulates HTTP calls for engine configuration, warmup, OCR extraction, duplicate checks, and batch commit.
- Image utilities
  - Compresses images, captures video frames, decodes QR codes, generates sample covers and shelf cards, and plays intake tones.
- Staged queue storage
  - Persists the canonical queue and pending QR temporary identifier to browser storage.
- List query helpers
  - Provide search matching and generic row sorting used by the render-only display layer.
- Shared list controls
  - Render the search input, filter counts, and sort selector consumed by the queue toolbar.
- Express server
  - Proxies OCR requests, validates payloads, persists cover images, records engine runs, and commits binders.
- Python OCR engine API
  - Validates uploads, enforces size/format limits, loads models, and returns extracted fields and confidence.

**Section sources**
- [BatchScannerView.tsx:158-162](file://src/components/BatchScannerView.tsx#L158-L162)
- [BatchScannerView.tsx:74-98](file://src/components/BatchScannerView.tsx#L74-L98)
- [BatchScannerView.tsx:1272-1297](file://src/components/BatchScannerView.tsx#L1272-L1297)
- [api.ts:96-190](file://src/lib/api.ts#L96-L190)
- [imageUtils.ts:12-74](file://src/lib/imageUtils.ts#L12-L74)
- [server.ts:764-956](file://server.ts#L764-L956)
- [api.py:24-90](file://engine/api.py#L24-L90)

## Architecture Overview
The OCR workflow proceeds as follows:

1. Intake
   - User uploads files or uses the camera.
   - Images are compressed and optionally QR-decoded before staging.
2. Staging
   - Each item enters the queue with an initial OCR state of queued.
   - Queue is persisted to browser storage after every change.
3. Render-only filtering and sorting
   - Tabs select all, exceptions, or ready rows.
   - Search matches file name, title, unit code, series code, date coverage, sticker ID, and OCR error.
   - Sort applies capture order, title, sticker/binder ID, or confidence.
   - Only `displayedQueue` reflects these choices; no mutation path reads it.
4. OCR processing
   - A worker loop dispatches up to `ocrConcurrency` items at a time.
   - Items transition to scanning, then ready or error based on the response.
5. Duplicate checking
   - Ready items are checked against existing registry and intra-batch metadata.
6. Commit
   - Required metadata is validated.
   - Duplicates are flagged; operator acknowledges if needed.
   - Batch is sent to the server, which persists binders and logs.

```mermaid
sequenceDiagram
participant Operator as "Operator"
participant BSV as "BatchScannerView.tsx"
participant IMG as "imageUtils.ts"
participant STORAGE as "stagedQueueStorage.ts"
participant API as "lib/api.ts"
participant SRV as "server.ts"
participant ENG as "engine/api.py"
Operator->>BSV : Upload / Capture
BSV->>IMG : compressCoverImage() / captureVideoFrame()
IMG-->>BSV : {dataUrl, base64, mimeType}
BSV->>BSV : buildStagedItem() + updateQueue()
BSV->>STORAGE : saveStagedQueue(items, pendingTempId)
BSV->>API : extractCoverOcr(base64, mime)
API->>SRV : POST /api/engine/process
SRV->>ENG : POST /process (multipart)
ENG-->>SRV : {title, unitCode, seriesCode, dateCoverage, volumeInfo, ...}
SRV-->>API : normalized result
API-->>BSV : OcrExtractionResult
BSV->>BSV : set ocrState = ready
Operator->>BSV : Filter/search/sort
BSV->>BSV : visibleQueue → displayedQueue (render only)
Operator->>BSV : Commit batch
BSV->>API : checkBatchDuplicates(items)
API->>SRV : POST /api/binders/check-duplicates
SRV-->>API : matches
BSV->>API : commitBatch(items, operatorName)
API->>SRV : POST /api/binders/batch
SRV-->>API : {count, binders}
API-->>BSV : success
BSV->>BSV : remove committed items, call onBatchCommitted()
```

**Diagram sources**
- [BatchScannerView.tsx:1078-1104](file://src/components/BatchScannerView.tsx#L1078-L1104)
- [BatchScannerView.tsx:991-1074](file://src/components/BatchScannerView.tsx#L991-L1074)
- [BatchScannerView.tsx:1244-1392](file://src/components/BatchScannerView.tsx#L1244-L1392)
- [BatchScannerView.tsx:1272-1297](file://src/components/BatchScannerView.tsx#L1272-L1297)
- [api.ts:185-248](file://src/lib/api.ts#L185-L248)
- [server.ts:764-956](file://server.ts#L764-L956)
- [server.ts:1234-1522](file://server.ts#L1234-L1522)
- [api.py:59-90](file://engine/api.py#L59-L90)

## Detailed Component Analysis

### Props and State Management
Props
- `locations`: available locations for defaulting and shelf switching.
- `categories`: categories used for suggested classification.
- `onBatchCommitted`: callback invoked after a successful commit with created binders and whether labels should open.

Key state
- Intake mode: standard or hands-free.
- Queue filter: all, exceptions, ready.
- Queue search text and sort state.
- OCR concurrency: loaded from engine config, defaults to one worker.
- Warmup state: idle, loading, ready, error.
- Queue: array of staged items with OCR state, metadata, and errors.
- Camera state: active, error, audio toggle, settle duration, QR follow-up requirement.
- Auto-shutter phases: idle, waiting_swap, motion_detected, settling, captured, awaiting_qr.
- Commit state: committing, error, success, pending prompt.

Persistence
- Queue is saved to browser storage after every mutation and restored on mount.
- Pending QR tempId is also persisted so a partial flow can resume.

Render-only view state
- `visibleQueue` selects the current tab’s rows.
- `displayedQueue` applies search and sort without touching the canonical queue.

**Section sources**
- [BatchScannerView.tsx:38-42](file://src/components/BatchScannerView.tsx#L38-L42)
- [BatchScannerView.tsx:158-239](file://src/components/BatchScannerView.tsx#L158-L239)
- [BatchScannerView.tsx:241-258](file://src/components/BatchScannerView.tsx#L241-L258)
- [BatchScannerView.tsx:341-377](file://src/components/BatchScannerView.tsx#L341-L377)
- [BatchScannerView.tsx:200-205](file://src/components/BatchScannerView.tsx#L200-L205)
- [BatchScannerView.tsx:1272-1297](file://src/components/BatchScannerView.tsx#L1272-L1297)

### Image Upload Handling and File Validation
- Only files whose MIME type starts with `image/` are accepted from the file input.
- Each file is compressed to JPEG with a maximum dimension of 1800 pixels.
- QR decoding is attempted first on the original file, then on the compressed copy if needed.
- If no QR is found, the item is staged without a sticker link unless required by the current flow.

Supported formats
- Client compression produces JPEG.
- Backend accepts JPEG, PNG, and WebP.
- Server-side validation enforces allowed MIME types and rejects empty or oversized data.

Size limitations
- Engine upload limit: 12 MB.
- Server-side base64 image limit: approximately 8 MB.
- Cover image save limit: 8 MB.

**Section sources**
- [BatchScannerView.tsx:1078-1104](file://src/components/BatchScannerView.tsx#L1078-L1104)
- [BatchScannerView.tsx:1119-1145](file://src/components/BatchScannerView.tsx#L1119-L1145)
- [imageUtils.ts:12-47](file://src/lib/imageUtils.ts#L12-L47)
- [server.ts:764-795](file://server.ts#L764-L795)
- [server.ts:156-179](file://server.ts#L156-L179)
- [api.py:24-25](file://engine/api.py#L24-L25)
- [api.py:64-72](file://engine/api.py#L64-L72)

### Batch Processing Queue and Concurrency
- New items start in `queued`.
- A worker effect scans the canonical `queue` and launches up to `ocrConcurrency` concurrent OCR jobs.
- Each job sets its item to `scanning`, calls the API, and updates to `ready` or `error`.
- Active workers and scanning IDs are tracked in refs to avoid stale closures.
- Queue changes are centralized through `updateQueue`, which synchronously updates a ref and React state, then persists.

Concurrent processing limits
- Default concurrency is one worker.
- The value can be overridden by the engine configuration endpoint.
- The server reads `ENGINE_CONCURRENCY` with bounds between 1 and 4.

**Section sources**
- [BatchScannerView.tsx:991-1074](file://src/components/BatchScannerView.tsx#L991-L1074)
- [BatchScannerView.tsx:1032-1115](file://src/components/BatchScannerView.tsx#L1032-L1115)
- [BatchScannerView.tsx:317-327](file://src/components/BatchScannerView.tsx#L317-L327)
- [BatchScannerView.tsx:273-293](file://src/components/BatchScannerView.tsx#L273-L293)
- [server.ts:36-40](file://server.ts#L36-L40)
- [server.ts:515-524](file://server.ts#L515-L524)

### Render-Only Queue Filtering and Sorting
The staged queue now has a clear separation between presentation and data:

- `queueFilter` selects among all staged items, exception items, and high-confidence ready items.
- `queueQuery` filters by file name, title, unit code, series code, date coverage, pre-assigned sticker ID, and OCR error.
- `queueSort` selects a key and direction from capture order, title, sticker/binder ID, or confidence.
- `visibleQueue` holds the filtered rows for the active tab.
- `displayedQueue` applies search and sort to `visibleQueue`.
- All write paths — commit, duplicate checks, persistence, worker dispatch, and removal — read `queue`, never `displayedQueue`.

This design keeps expensive or side-effecting logic deterministic while allowing fast, isolated re-renders for search and sort.

```mermaid
flowchart TD
QUEUE["Canonical queue state"] --> FILTER["visibleQueue by tab"]
FILTER --> SEARCH["Search match"]
SEARCH --> SORT["sortRows by selected key and direction"]
SORT --> DISPLAYED["displayedQueue (render only)"]
DISPLAYED --> RENDER["UI rows"]
QUEUE --> WORKER["OCR worker dispatch"]
QUEUE --> DUPE["Duplicate checks"]
QUEUE --> COMMIT["Commit and persistence"]
```

**Diagram sources**
- [BatchScannerView.tsx:74-98](file://src/components/BatchScannerView.tsx#L74-L98)
- [BatchScannerView.tsx:1227-1297](file://src/components/BatchScannerView.tsx#L1227-L1297)
- [BatchScannerView.tsx:1032-1115](file://src/components/BatchScannerView.tsx#L1032-L1115)
- [BatchScannerView.tsx:1312-1369](file://src/components/BatchScannerView.tsx#L1312-L1369)
- [BatchScannerView.tsx:1373-1459](file://src/components/BatchScannerView.tsx#L1373-L1459)

**Section sources**
- [BatchScannerView.tsx:74-98](file://src/components/BatchScannerView.tsx#L74-L98)
- [BatchScannerView.tsx:200-205](file://src/components/BatchScannerView.tsx#L200-L205)
- [BatchScannerView.tsx:1272-1297](file://src/components/BatchScannerView.tsx#L1272-L1297)
- [BatchScannerView.tsx:1299-1303](file://src/components/BatchScannerView.tsx#L1299-L1303)
- [listQuery.ts](file://src/lib/listQuery.ts)
- [ListControls.tsx](file://src/components/ListControls.tsx)

### Progress Tracking and Status Updates
- Each item exposes `ocrState`, `ocrError`, confidence, review reasons, and engine run details.
- Derived counts show queued, scanning, error, and exception totals.
- Phase banner and dot reflect camera/shutter state during hands-free capture.
- Warmup status shows model load progress and readiness.
- Storage errors are surfaced when browser persistence fails.
- Queue health pills show ready, processing, waiting, blocked, potential duplicate, exception, pending QR, and failed counts.

Real-time updates
- OCR results update the queue immediately.
- Duplicate checks run automatically when ready items finish OCR or are edited.
- Commit buttons disable while warming up, committing, checking duplicates, or when a pending QR remains.

**Section sources**
- [BatchScannerView.tsx:1186-1235](file://src/components/BatchScannerView.tsx#L1186-L1235)
- [BatchScannerView.tsx:1394-1441](file://src/components/BatchScannerView.tsx#L1394-L1441)
- [BatchScannerView.tsx:295-315](file://src/components/BatchScannerView.tsx#L295-L315)
- [BatchScannerView.tsx:1491-1504](file://src/components/BatchScannerView.tsx#L1491-L1504)
- [BatchScannerView.tsx:2158-2196](file://src/components/BatchScannerView.tsx#L2158-L2196)

### Error Handling
- Camera permission failures display a user-facing message.
- OCR extraction failures mark the item as errored with a message.
- Timeout or unreachable engine returns a descriptive error and leaves the item staged for retry.
- Duplicate detection failures do not block the rest of the UI; they simply clear matches.
- Commit errors are shown inline and do not clear the queue until resolved.

**Section sources**
- [BatchScannerView.tsx:464-472](file://src/components/BatchScannerView.tsx#L464-L472)
- [BatchScannerView.tsx:1060-1071](file://src/components/BatchScannerView.tsx#L1060-L1071)
- [server.ts:945-955](file://server.ts#L945-L955)
- [BatchScannerView.tsx:1279-1283](file://src/components/BatchScannerView.tsx#L1279-L1283)
- [BatchScannerView.tsx:1358-1364](file://src/components/BatchScannerView.tsx#L1358-L1364)

### Integration with the Backend OCR Engine API
Client calls
- `getEngineConfig()` retrieves engine name, device, max dimension, models, concurrency, and timeout.
- `warmEngine()` preloads models to reduce cold-start latency.
- `extractCoverOcr(imageBase64, mimeType)` sends the compressed image for OCR.
- `checkBatchDuplicates(items)` compares staged metadata against registry and other staged items.
- `commitBatch(items, operatorName)` persists binders and returns created records.

Server behavior
- `/api/engine/config` reports configured values.
- `/api/engine/warmup` proxies to the Python engine warmup endpoint.
- `/api/engine/process` validates MIME and base64, forwards multipart to the engine, records engine runs, and normalizes the response.
- `/api/binders/check-duplicates` performs tokenized title/date/series matching.
- `/api/binders/batch` creates binders, saves cover images, marks stickers used, and logs indexing.

Python engine behavior
- Accepts JPEG, PNG, or WebP.
- Enforces 12 MB upload limit.
- Returns extracted fields, confidence, metadata schema, and engine diagnostics.

**Section sources**
- [api.ts:96-248](file://src/lib/api.ts#L96-L248)
- [server.ts:515-524](file://server.ts#L515-L524)
- [server.ts:526-550](file://server.ts#L526-L550)
- [server.ts:764-956](file://server.ts#L764-L956)
- [server.ts:1234-1522](file://server.ts#L1234-L1522)
- [api.py:24-90](file://engine/api.py#L24-L90)

### Hands-Free Camera Workflow and Auto-Shutter
- Starts the rear camera with ideal dimensions and guards against double-starts.
- Captures frames at intervals and computes grayscale difference to detect motion and stillness.
- Transitions through phases:
  - Waiting for swap
  - Motion detected
  - Settling
  - Captured
  - Awaiting QR
- When stable, it captures the cover and optionally requires a QR sticker scan afterward.
- Shelf-switch QR cards update the active location and show a banner.
- Manual snap is debounced and respects focus rules.

```mermaid
flowchart TD
Start(["Camera started"]) --> WaitSwap["Waiting for swap"]
WaitSwap --> Motion{"Motion detected?"}
Motion --> |Yes| Settle["Settling"]
Motion --> |No| WaitSwap
Settle --> Stable{"Still for settleMs?"}
Stable --> |No| Motion
Stable --> |Yes| CheckShelfQR["Check for shelf QR"]
CheckShelfQR --> |Shelf card| SwitchLocation["Switch active location"]
CheckShelfQR --> |Not shelf| CaptureCover["Capture cover"]
CaptureCover --> RequireQR{"QR follow-up required?"}
RequireQR --> |Yes| AwaitQR["Await binder QR"]
RequireQR --> |No| Staged["Staged"]
AwaitQR --> FoundQR{"QR found?"}
FoundQR --> |Yes| LinkQR["Link QR to cover"]
FoundQR --> |No| Warn["Warn and continue"]
LinkQR --> Staged
Warn --> Staged
SwitchLocation --> WaitSwap
Staged --> WaitSwap
```

**Diagram sources**
- [BatchScannerView.tsx:431-473](file://src/components/BatchScannerView.tsx#L431-L473)
- [BatchScannerView.tsx:837-966](file://src/components/BatchScannerView.tsx#L837-L966)
- [BatchScannerView.tsx:559-661](file://src/components/BatchScannerView.tsx#L559-L661)
- [BatchScannerView.tsx:671-728](file://src/components/BatchScannerView.tsx#L671-L728)

### Duplicate Detection and Pre-Commit Validation
- Metadata-based duplicate detection runs automatically when ready items finish OCR or are edited.
- Checks include exact title matches and similar titles with identical date coverage and series information.
- Intra-batch duplicates are also detected.
- Before commit, a fresh check is performed; unacknowledged matches prompt the operator.
- Required metadata fields are validated before sending the batch.

**Section sources**
- [BatchScannerView.tsx:1244-1301](file://src/components/BatchScannerView.tsx#L1244-L1301)
- [BatchScannerView.tsx:1305-1392](file://src/components/BatchScannerView.tsx#L1305-L1392)
- [server.ts:1234-1403](file://server.ts#L1234-L1403)

### Commit Flow and Post-Commit Actions
- Commits only items that are ready and not blocked by duplicate warnings.
- Reverses the newest-first queue to preserve scan order on the server.
- Saves cover images, assigns binder codes and QR tokens, and logs indexing.
- On success, removes committed items from the queue and invokes `onBatchCommitted` with created binders and optional label opening.

**Section sources**
- [BatchScannerView.tsx:1305-1392](file://src/components/BatchScannerView.tsx#L1305-L1392)
- [server.ts:1405-1522](file://server.ts#L1405-L1522)

### Supported Image Formats, Size Limits, and Concurrent Processing
- Supported formats: JPEG, PNG, WebP.
- Maximum upload size: 12 MB at the engine endpoint; ~8 MB enforced by the server for base64 images.
- Concurrency:
  - Frontend concurrency controlled by `ocrConcurrency`, initialized from engine config.
  - Server concurrency bounded by `ENGINE_CONCURRENCY`, default 1, maximum 4.

**Section sources**
- [api.ts:45-52](file://src/lib/api.ts#L45-L52)
- [server.ts:36-40](file://server.ts#L36-L40)
- [server.ts:764-795](file://server.ts#L764-L795)
- [api.py:24-25](file://engine/api.py#L24-L25)
- [api.py:64-72](file://engine/api.py#L64-L72)

### User Feedback Mechanisms
- Phase banner and colored dot communicate camera state.
- Short notices appear for warnings and successes.
- Audio cues play for success, warning, and shelf switch events.
- Warmup messages indicate model loading progress.
- Storage errors inform users when browser persistence fails.
- Queue health pills summarize ready, processing, waiting, blocked, duplicate, exception, pending QR, and failed states.

**Section sources**
- [BatchScannerView.tsx:385-398](file://src/components/BatchScannerView.tsx#L385-L398)
- [BatchScannerView.tsx:1394-1441](file://src/components/BatchScannerView.tsx#L1394-L1441)
- [imageUtils.ts:255-298](file://src/lib/imageUtils.ts#L255-L298)
- [BatchScannerView.tsx:295-315](file://src/components/BatchScannerView.tsx#L295-L315)
- [BatchScannerView.tsx:1491-1504](file://src/components/BatchScannerView.tsx#L1491-L1504)
- [BatchScannerView.tsx:2158-2196](file://src/components/BatchScannerView.tsx#L2158-L2196)

### Integration Patterns with Other Views
- The view receives `locations` and `categories` as props and emits `onBatchCommitted(createdBinders, openLabels)`.
- Other views can consume created binders to navigate to detail screens or open label printing.
- The same API layer is reused across the application for binders, categories, locations, and engine operations.

**Section sources**
- [BatchScannerView.tsx:38-42](file://src/components/BatchScannerView.tsx#L38-L42)
- [BatchScannerView.tsx:1357-1357](file://src/components/BatchScannerView.tsx#L1357-L1357)
- [api.ts:161-394](file://src/lib/api.ts#L161-L394)

## Dependency Analysis
The component depends on:

- React hooks for state, effects, and memoization.
- `jsqr` for live and offline QR decoding.
- `lucide-react` icons for UI affordances.
- Shared types for staged items, binders, categories, and locations.
- Client API for all network calls.
- Image utilities for compression, frame capture, QR parsing, and audio.
- Staged queue storage for browser persistence.
- List query helpers for search and sort.
- Shared list controls for the queue toolbar.
- Server endpoints for OCR, duplicates, and commit.
- Python engine for OCR execution and model warmup.

```mermaid
graph LR
BSV["BatchScannerView.tsx"] --> API["lib/api.ts"]
BSV --> IMG["lib/imageUtils.ts"]
BSV --> STORAGE["lib/stagedQueueStorage.ts"]
BSV --> LIST_QUERY["lib/listQuery.ts"]
BSV --> LIST_CONTROLS["components/ListControls.tsx"]
API --> SRV["server.ts"]
SRV --> PY["engine/api.py"]
BSV --> TYPES["types.ts"]
BSV --> ICONS["lucide-react"]
BSV --> JSQR["jsqr"]
```

**Diagram sources**
- [BatchScannerView.tsx:1-46](file://src/components/BatchScannerView.tsx#L1-L46)
- [api.ts:1-15](file://src/lib/api.ts#L1-L15)
- [server.ts:1-12](file://server.ts#L1-L12)
- [api.py:1-22](file://engine/api.py#L1-L22)

**Section sources**
- [BatchScannerView.tsx:1-46](file://src/components/BatchScannerView.tsx#L1-L46)
- [api.ts:1-394](file://src/lib/api.ts#L1-L394)
- [server.ts:1-800](file://server.ts#L1-L800)
- [api.py:1-126](file://engine/api.py#L1-L126)

## Performance Considerations
- Use the warmup endpoint before starting a shift to avoid cold-start delays.
- Keep `ocrConcurrency` aligned with engine capacity; default is one worker.
- Prefer JPEG compression with a maximum dimension of 1800 pixels to balance quality and payload size.
- Avoid large batches in duplicate checks; the endpoint caps at 500 items.
- Debounce manual snaps and auto-shutter ticks to prevent excessive processing.
- Persist queue changes asynchronously to avoid blocking UI updates.
- Keep filtering and sorting render-only so search and sort do not trigger duplicate checks, persistence, or worker dispatch.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:

- Camera unavailable
  - Ensure browser permissions are granted and HTTPS context is active.
  - The component displays a specific error message when access fails.

- OCR extraction failed
  - The item moves to error state with a message.
  - Verify supported format and size limits.
  - Retry after confirming the engine is reachable and warmed up.

- Engine timeout
  - The server returns a timeout error and leaves the item staged for retry.
  - Adjust `ENGINE_REQUEST_TIMEOUT_MS` if necessary.

- Duplicate detection errors
  - The UI continues normally; matches are cleared.
  - Re-run duplicate check after editing metadata.

- Browser storage errors
  - A notice appears when staged covers cannot be saved or restored.
  - Keep the page open and resolve storage restrictions.

- Queue search or sort does not change results
  - Confirm the active tab is correct.
  - Remember that filtering and sorting apply only to `displayedQueue`; data operations still use the full queue.

**Section sources**
- [BatchScannerView.tsx:464-472](file://src/components/BatchScannerView.tsx#L464-L472)
- [BatchScannerView.tsx:1060-1071](file://src/components/BatchScannerView.tsx#L1060-L1071)
- [server.ts:945-955](file://server.ts#L945-L955)
- [BatchScannerView.tsx:1279-1283](file://src/components/BatchScannerView.tsx#L1279-L1283)
- [BatchScannerView.tsx:241-258](file://src/components/BatchScannerView.tsx#L241-L258)
- [BatchScannerView.tsx:1272-1297](file://src/components/BatchScannerView.tsx#L1272-L1297)

## Conclusion
The Batch Scanner View provides a robust, real-time intake experience for binder covers. It combines camera capture, file upload, QR linking, OCR processing, duplicate detection, and batch commit into a cohesive workflow. With configurable concurrency, strict validation, clear user feedback, and a render-only filtering and sorting layer, it scales from single-operator desks to higher-throughput environments while preserving data integrity and operator control.

[No sources needed since this section summarizes without analyzing specific files]