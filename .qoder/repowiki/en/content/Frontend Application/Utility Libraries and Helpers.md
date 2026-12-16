# Utility Libraries and Helpers

<cite>
**Referenced Files in This Document**
- [api.ts](file://src/lib/api.ts)
- [imageUtils.ts](file://src/lib/imageUtils.ts)
- [stagedQueueStorage.ts](file://src/lib/stagedQueueStorage.ts)
- [listQuery.ts](file://src/lib/listQuery.ts)
- [listSort.ts](file://src/lib/listSort.ts)
- [ListControls.tsx](file://src/components/ListControls.tsx)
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
This document explains the frontend utility libraries that power binder cover intake, OCR processing, batch operations, and consistent list management:
- API client library for backend communication with enhanced query parameter handling
- Image utilities for cover compression, QR handling, sample generation, overdue detection, CSV export, and optimized timestamp formatting
- Staged queue storage for durable, browser-based batch operation management
- List filtering and sorting utilities providing consistent search, sort, and filter functionality across all views
- ListControls component library offering reusable UI components for search bars, sortable columns, and filter controls

It also shows how these utilities integrate with React components such as the Batch Scanner, App shell, and various data views, including request/response patterns, error handling, configuration options, and practical usage examples.

## Project Structure
The utilities live under `src/lib` and are consumed by React components and server-side endpoints:
- `src/lib/api.ts`: Typed HTTP client wrapping fetch calls to `/api/*` endpoints with enhanced query parameter support.
- `src/lib/imageUtils.ts`: Browser image helpers, QR decoding/parsing, audio feedback, sample cover generation, overdue detection, CSV download, and optimized short date formatting.
- `src/lib/stagedQueueStorage.ts`: IndexedDB-backed staged queue persistence with validation and write batching.
- `src/lib/listQuery.ts`: Shared filtering/sorting helpers for in-memory list views with search matching, row sorting, and sort state management.
- `src/lib/listSort.ts`: Centralized sort column definitions shared between server whitelists and client controls.
- `src/components/ListControls.tsx`: Reusable React components for list toolbars, sortable table headers, sort selectors, and filter controls.
- `src/types.ts`: Shared TypeScript interfaces used by both utilities and UI components.
- `src/components/BatchScannerView.tsx`: Orchestrates camera capture, staging, OCR queueing, duplicate checks, and commit flows using all utilities.
- `src/App.tsx`: Loads reference data through the API client.
- `server.ts`: Server-side handlers for cover images, OCR processing, and list endpoint sorting.
- `README.md`: Configuration variables and operational notes.

```mermaid
graph TB
subgraph "React UI"
BSV["BatchScannerView.tsx"]
APP["App.tsx"]
LTV["ListViews (Audits, Categories, etc.)"]
end
subgraph "Utility Libraries"
API["api.ts"]
IMG["imageUtils.ts"]
SQS["stagedQueueStorage.ts"]
LQ["listQuery.ts"]
LS["listSort.ts"]
LC["ListControls.tsx"]
TYPES["types.ts"]
end
subgraph "Backend"
SRV["server.ts"]
end
BSV --> API
BSV --> IMG
BSV --> SQS
LTV --> LQ
LTV --> LS
LTV --> LC
APP --> API
API --> SRV
SQS --> TYPES
IMG --> TYPES
LQ --> TYPES
LS --> TYPES
LC --> LQ
```

**Diagram sources**
- [BatchScannerView.tsx:20-35](file://src/components/BatchScannerView.tsx#L20-L35)
- [App.tsx:59-93](file://src/App.tsx#L59-L93)
- [api.ts:17-30](file://src/lib/api.ts#L17-L30)
- [imageUtils.ts:1-10](file://src/lib/imageUtils.ts#L1-L10)
- [stagedQueueStorage.ts:1-17](file://src/lib/stagedQueueStorage.ts#L1-L17)
- [listQuery.ts:1-84](file://src/lib/listQuery.ts#L1-L84)
- [listSort.ts:1-51](file://src/lib/listSort.ts#L1-L51)
- [ListControls.tsx:1-200](file://src/components/ListControls.tsx#L1-L200)
- [server.ts:764-795](file://server.ts#L764-L795)

**Section sources**
- [BatchScannerView.tsx:20-35](file://src/components/BatchScannerView.tsx#L20-L35)
- [App.tsx:59-93](file://src/App.tsx#L59-L93)
- [api.ts:1-403](file://src/lib/api.ts#L1-L403)
- [imageUtils.ts:1-477](file://src/lib/imageUtils.ts#L1-L477)
- [stagedQueueStorage.ts:1-209](file://src/lib/stagedQueueStorage.ts#L1-L209)
- [listQuery.ts:1-84](file://src/lib/listQuery.ts#L1-L84)
- [listSort.ts:1-51](file://src/lib/listSort.ts#L1-L51)
- [ListControls.tsx:1-200](file://src/components/ListControls.tsx#L1-L200)
- [types.ts:1-281](file://src/types.ts#L1-L281)
- [server.ts:764-795](file://server.ts#L764-L795)
- [README.md:209-226](file://README.md#L209-L226)

## Core Components
- API client (`api.ts`)
  - Centralized `request<T>()` helper sets JSON headers, parses responses, and throws on non-OK status.
  - Methods include engine config/warmup, OCR extraction, binder CRUD, circulation, categories/locations, audits, reports, stickers, and batch duplicate checking/committing.
  - Query builders use URLSearchParams for consistent parameter handling and support typed sort keys via `BinderSortKey`.
  - Request/response types are aligned with `types.ts`.

- Image utilities (`imageUtils.ts`)
  - Compresses images to JPEG with configurable max dimension and quality.
  - Captures frames from `<video>` elements.
  - Generates sample covers, stickered covers, and shelf cards.
  - Decodes and parses QR payloads into structured kinds (shelf, binder, generic).
  - Provides audio feedback, optimized short date formatting, overdue detection, and CSV download.

- Staged queue storage (`stagedQueueStorage.ts`)
  - Persists staged items and active queue metadata in IndexedDB.
  - Validates stored items against `BatchStagedItem` shape before restoring.
  - Batches writes and tracks pending QR tempId across sessions.

- List filtering and sorting utilities (`listQuery.ts`, `listSort.ts`)
  - `matchesSearch()` performs case-insensitive substring matching across multiple fields.
  - `sortRows()` provides stable sorting with empty value handling and numeric/locale-aware comparison.
  - `flipSort()` manages sort state toggling with default directions.
  - Sort column definitions provide centralized configuration for server and client consistency.

- ListControls component library (`ListControls.tsx`)
  - `ListToolbar` provides search input with clear button and result counts.
  - `SortableTh` creates accessible sortable table headers with visual indicators.
  - `SortSelect` offers dropdown-based sorting with direction toggle.
  - `FilterSelect` provides standardized filter dropdowns.

**Section sources**
- [api.ts:17-30](file://src/lib/api.ts#L17-L30)
- [api.ts:96-403](file://src/lib/api.ts#L96-L403)
- [imageUtils.ts:12-74](file://src/lib/imageUtils.ts#L12-L74)
- [imageUtils.ts:120-210](file://src/lib/imageUtils.ts#L120-L210)
- [imageUtils.ts:217-253](file://src/lib/imageUtils.ts#L217-L253)
- [imageUtils.ts:300-436](file://src/lib/imageUtils.ts#L300-L436)
- [imageUtils.ts:438-477](file://src/lib/imageUtils.ts#L438-L477)
- [stagedQueueStorage.ts:24-80](file://src/lib/stagedQueueStorage.ts#L24-L80)
- [stagedQueueStorage.ts:115-154](file://src/lib/stagedQueueStorage.ts#L115-L154)
- [stagedQueueStorage.ts:156-209](file://src/lib/stagedQueueStorage.ts#L156-L209)
- [listQuery.ts:17-84](file://src/lib/listQuery.ts#L17-L84)
- [listSort.ts:15-51](file://src/lib/listSort.ts#L15-L51)
- [ListControls.tsx:17-200](file://src/components/ListControls.tsx#L17-L200)
- [types.ts:184-220](file://src/types.ts#L184-L220)

## Architecture Overview
The intake flow integrates camera/file input, image utilities, staged queue persistence, OCR via the API client, and batch commit. The list management architecture provides consistent filtering and sorting across all data views.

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

**Updated**: List management flow for data views:

```mermaid
flowchart TD
Start(["Data View"]) --> Search["User enters search query"]
Search --> Filter["matchesSearch() filters rows"]
Filter --> Sort["sortRows() applies sorting"]
Sort --> Display["Display filtered & sorted results"]
Display --> Controls["ListControls UI components"]
Controls --> SortState["flipSort() manages sort state"]
SortState --> Sort
```

**Diagram sources**
- [BatchScannerView.tsx:520-551](file://src/components/BatchScannerView.tsx#L520-L551)
- [BatchScannerView.tsx:991-1074](file://src/components/BatchScannerView.tsx#L991-L1074)
- [BatchScannerView.tsx:1078-1104](file://src/components/BatchScannerView.tsx#L1078-L1104)
- [api.ts:185-190](file://src/lib/api.ts#L185-L190)
- [api.ts:207-248](file://src/lib/api.ts#L207-L248)
- [api.ts:350-361](file://src/lib/api.ts#L350-L361)
- [server.ts:764-795](file://server.ts#L764-L795)
- [listQuery.ts:17-84](file://src/lib/listQuery.ts#L17-L84)

## Detailed Component Analysis

### API Client Library
Responsibilities:
- Normalize requests with JSON content type and parse responses.
- Throw typed errors when responses are not OK.
- Provide strongly-typed methods for engine, OCR, binders, locations, categories, audits, reports, stickers, and batch operations.

Key behaviors:
- `request<T>()` centralizes header injection and error throwing.
- Query builders use URLSearchParams for consistent parameter handling.
- `getCirculationLogs()` accepts an options object with search, sortBy, and sortDir parameters.
- Training endpoints require an `x-training-token` header.
- `BinderQueryParams.sortBy` uses `BinderSortKey` type for compile-time validation.

Usage example paths:
- Engine warmup and config: [api.ts:97-114](file://src/lib/api.ts#L97-L114)
- OCR extraction: [api.ts:185-190](file://src/lib/api.ts#L185-L190)
- Duplicate check and batch commit: [api.ts:207-248](file://src/lib/api.ts#L207-L248)
- Binder updates and circulation: [api.ts:250-296](file://src/lib/api.ts#L250-L296)
- Locations/categories/audits/reports: [api.ts:298-402](file://src/lib/api.ts#L298-L402)
- Circulation logs: [api.ts:350-361](file://src/lib/api.ts#L350-L361)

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
- [api.ts:96-403](file://src/lib/api.ts#L96-L403)
- [App.tsx:59-93](file://src/App.tsx#L59-L93)
- [BatchScannerView.tsx:273-315](file://src/components/BatchScannerView.tsx#L273-L315)
- [BatchScannerView.tsx:991-1074](file://src/components/BatchScannerView.tsx#L991-L1074)

### Image Utilities
Responsibilities:
- Compress uploaded images and video frames to JPEG with size limits.
- Generate sample binder covers, stickered covers, and shelf cards.
- Decode QR codes from images and parse Folio payloads.
- Provide audio feedback, optimized date formatting, overdue detection, and CSV export.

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
- `formatShortDateTime(iso)` formats timestamps using a module-level `Intl.DateTimeFormat` instance for improved performance.

Usage example paths:
- Compression and frame capture: [imageUtils.ts:12-74](file://src/lib/imageUtils.ts#L12-L74)
- Sample cover generation: [imageUtils.ts:120-210](file://src/lib/imageUtils.ts#L120-L210)
- QR parsing and decoding: [imageUtils.ts:217-253](file://src/lib/imageUtils.ts#L217-L253)
- Stickered cover and shelf card generation: [imageUtils.ts:300-436](file://src/lib/imageUtils.ts#L300-L436)
- Overdue detection and CSV export: [imageUtils.ts:454-477](file://src/lib/imageUtils.ts#L454-L477)
- Optimized short date formatting: [imageUtils.ts:438-452](file://src/lib/imageUtils.ts#L438-L452)

Integration with React:
- `BatchScannerView.tsx` imports and uses compression, frame capture, sample generation, QR parsing, audio feedback, and timestamp formatting throughout capture, staging, and display logic.

Error management:
- Canvas context unavailability throws errors.
- Image decode failures reject promises.
- Audio playback errors are caught and ignored to respect autoplay policies.
- Invalid ISO inputs return the original string instead of failing formatting.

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
- [imageUtils.ts:438-477](file://src/lib/imageUtils.ts#L438-L477)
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

### List Filtering and Sorting Utilities
Responsibilities:
- Provide consistent in-memory filtering and sorting for React list views.
- Handle search queries across multiple fields with case-insensitive matching.
- Manage sort state with proper direction toggling and default values.
- Ensure stable sorting with empty value handling and locale-aware comparisons.

Key functions:
- `matchesSearch(query, ...fields)` performs case-insensitive substring matching across string fields.
- `sortRows(rows, sortBy, sortDir, accessors)` returns a new sorted array without mutation, handling empty values and numeric/string comparisons.
- `flipSort(state, key, defaultDir)` toggles sort direction when re-selecting the same column.

Types and interfaces:
- `SortDir`: 'asc' | 'desc' for sort direction.
- `SortValue`: string | number | null | undefined for sortable values.
- `SortAccessors<T>`: Record mapping field names to accessor functions.
- `SortState`: Current sort configuration with field and direction.

Usage patterns:
- Define sort options with default directions per field.
- Create accessor functions to extract sortable values from data objects.
- Use `useMemo` to optimize filtering and sorting performance.

Integration with React:
- Used extensively in AuditsView, CategoriesView, LocationsView, ReportsView, and QrLabelsView.
- Combined with ListControls components for consistent UI experience.

```mermaid
flowchart TD
Start(["Filter & Sort Data"]) --> Search["Apply matchesSearch()"]
Search --> Sort["Apply sortRows()"]
Sort --> EmptyCheck{"Empty values?"}
EmptyCheck --> |Yes| Last["Sort empty values last"]
EmptyCheck --> |No| Compare["Compare values"]
Compare --> Numeric{"Numeric comparison?"}
Numeric --> |Yes| NumSort["Number subtraction"]
Numeric --> |No| Locale["Locale-aware string comparison"]
NumSort --> Direction["Apply sort direction"]
Locale --> Direction
Last --> Direction
Direction --> Stable["Maintain original order for equal values"]
Stable --> Result["Return sorted array"]
```

**Diagram sources**
- [listQuery.ts:17-84](file://src/lib/listQuery.ts#L17-L84)

**Section sources**
- [listQuery.ts:1-84](file://src/lib/listQuery.ts#L1-L84)
- [AuditsView.tsx:6-8](file://src/components/AuditsView.tsx#L6-L8)
- [AuditsView.tsx:77-108](file://src/components/AuditsView.tsx#L77-L108)
- [CategoriesView.tsx:5-6](file://src/components/CategoriesView.tsx#L5-L6)
- [CategoriesView.tsx:46-55](file://src/components/CategoriesView.tsx#L46-L55)
- [LocationsView.tsx:5-6](file://src/components/LocationsView.tsx#L5-L6)
- [LocationsView.tsx:70-112](file://src/components/LocationsView.tsx#L70-L112)

### Sort Column Definitions
Responsibilities:
- Provide centralized sort column metadata shared between server and client.
- Define SQL expressions for server-side sorting.
- Establish default sort directions for each column.
- Maintain type safety with TypeScript constraints.

Key definitions:
- `BINDER_SORT_COLUMNS`: Sortable columns for binder registry with SQL expressions for title, binder code, QR token, status, category, location, date coverage, due date, borrower, created/updated timestamps.
- `CIRCULATION_SORT_COLUMNS`: Sortable columns for circulation logs with SQL expressions for timestamp, action, binder info, actor name, department, and due date.
- `BINDER_SORT_LIST` and `CIRCULATION_SORT_LIST`: Array versions for UI rendering.

Server integration:
- Imported directly by `server.ts` for whitelist validation.
- Ensures client and server agree on valid sort columns.

Client integration:
- Used by `BinderRegistryView.tsx` and `CirculationView.tsx` for sort dropdowns.
- Provides type-safe sort key selection.

**Section sources**
- [listSort.ts:1-51](file://src/lib/listSort.ts#L1-L51)
- [BinderRegistryView.tsx:16](file://src/components/BinderRegistryView.tsx#L16)
- [CirculationView.tsx:13-14](file://src/components/CirculationView.tsx#L13-L14)
- [api.ts:16](file://src/lib/api.ts#L16)

### ListControls Component Library
Responsibilities:
- Provide reusable React components for consistent list user interfaces.
- Implement accessible search inputs with clear functionality.
- Create sortable table headers with visual indicators.
- Offer dropdown-based sorting and filtering controls.

Key components:
- `ListToolbar`: Search input with placeholder, clear button, result counts, and optional children for additional controls.
- `SortableTh`: Accessible table header with sort direction indicators and ARIA attributes.
- `SortSelect`: Dropdown for selecting sort columns with direction toggle button.
- `FilterSelect`: Standardized filter dropdown with label and options.

Props and configuration:
- All components accept className overrides for styling flexibility.
- Sort components integrate with `SortDir` type from `listQuery.ts`.
- Toolbar components track shown vs total counts for user feedback.

Usage patterns:
- Wrap list controls in `ListToolbar` with search and count information.
- Use `SortableTh` for table headers requiring sort functionality.
- Combine `SortSelect` with `flipSort()` for state management.
- Apply `FilterSelect` for categorical filtering options.

Integration with React:
- Used across AuditsView, CategoriesView, LocationsView, CirculationView, QrLabelsView, and BatchScannerView.
- Consistent styling with Tailwind CSS classes.

**Section sources**
- [ListControls.tsx:1-200](file://src/components/ListControls.tsx#L1-L200)
- [AuditsView.tsx:8](file://src/components/AuditsView.tsx#L8)
- [CategoriesView.tsx:6](file://src/components/CategoriesView.tsx#L6)
- [LocationsView.tsx:6](file://src/components/LocationsView.tsx#L6)
- [BinderRegistryView.tsx:18](file://src/components/BinderRegistryView.tsx#L18)
- [CirculationView.tsx:14](file://src/components/CirculationView.tsx#L14)
- [QrLabelsView.tsx:16](file://src/components/QrLabelsView.tsx#L16)
- [BatchScannerView.tsx:38](file://src/components/BatchScannerView.tsx#L38)

## Dependency Analysis
- `BatchScannerView.tsx` depends on:
  - `api.ts` for engine config, warmup, OCR, stickers, duplicates, and commit.
  - `imageUtils.ts` for compression, frame capture, sample generation, QR parsing, audio feedback, and timestamp formatting.
  - `stagedQueueStorage.ts` for hydration and persistence.
  - `ListControls.tsx` for toolbar and sort select components.
  - `types.ts` for shared shapes like `BatchStagedItem`, `Binder`, `LocationItem`, `CategoryItem`.
- `App.tsx` depends on `api.ts` for reference data loading and `listSort.ts` for sort column definitions.
- Data view components depend on:
  - `listQuery.ts` for filtering and sorting logic.
  - `listSort.ts` for sort column metadata.
  - `ListControls.tsx` for UI components.
- `server.ts` implements `/api/engine/process` and cover image saving, validating MIME and size constraints, and supports list endpoint sorting.

```mermaid
graph LR
BSV["BatchScannerView.tsx"] --> API["api.ts"]
BSV --> IMG["imageUtils.ts"]
BSV --> SQS["stagedQueueStorage.ts"]
BSV --> LC["ListControls.tsx"]
BSV --> TYPES["types.ts"]
APP["App.tsx"] --> API
APP --> LS["listSort.ts"]
DVT["Data Views"] --> LQ["listQuery.ts"]
DVT --> LS
DVT --> LC
API --> SRV["server.ts"]
```

**Diagram sources**
- [BatchScannerView.tsx:20-35](file://src/components/BatchScannerView.tsx#L20-L35)
- [App.tsx:59-93](file://src/App.tsx#L59-L93)
- [api.ts:1-403](file://src/lib/api.ts#L1-L403)
- [server.ts:764-795](file://server.ts#L764-L795)
- [listQuery.ts:1-84](file://src/lib/listQuery.ts#L1-L84)
- [listSort.ts:1-51](file://src/lib/listSort.ts#L1-L51)
- [ListControls.tsx:1-200](file://src/components/ListControls.tsx#L1-L200)

**Section sources**
- [BatchScannerView.tsx:20-35](file://src/components/BatchScannerView.tsx#L20-L35)
- [App.tsx:59-93](file://src/App.tsx#L59-L93)
- [api.ts:1-403](file://src/lib/api.ts#L1-L403)
- [server.ts:764-795](file://server.ts#L764-L795)
- [listQuery.ts:1-84](file://src/lib/listQuery.ts#L1-L84)
- [listSort.ts:1-51](file://src/lib/listSort.ts#L1-L51)
- [ListControls.tsx:1-200](file://src/components/ListControls.tsx#L1-L200)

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
- List filtering and sorting:
  - Uses `useMemo` hooks to optimize filtering and sorting computations.
  - Stable sorting maintains original order for equal values.
  - Empty value handling ensures consistent sort behavior.
  - Locale-aware string comparison provides natural sorting for international text.
- Timestamp formatting:
  - `formatShortDateTime()` caches a single `Intl.DateTimeFormat` instance at module scope to avoid repeated formatter construction during high-frequency rendering.
  - Normalizes mixed ISO and space-separated strings before formatting.
  - Returns a neutral placeholder for missing values and falls back to the original string for invalid dates.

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
- List filtering issues:
  - Search not working: Verify `matchesSearch()` receives string fields; non-string values are skipped.
  - Sort not applying: Ensure accessor functions return comparable values and sort keys exist in accessors object.
  - Sort direction not toggling: Check that `flipSort()` receives correct default directions for each column.
  - UI components not rendering: Verify prop types match component expectations and className overrides don't break layout.
- Timestamp formatting issues:
  - Unexpected output: Confirm input is a valid ISO string or space-separated datetime; invalid values fall back to the original string.
  - Performance concerns: Formatting uses a shared `Intl.DateTimeFormat` instance to minimize allocation overhead.

**Section sources**
- [BatchScannerView.tsx:464-473](file://src/components/BatchScannerView.tsx#L464-L473)
- [BatchScannerView.tsx:1060-1071](file://src/components/BatchScannerView.tsx#L1060-L1071)
- [stagedQueueStorage.ts:24-59](file://src/lib/stagedQueueStorage.ts#L24-L59)
- [stagedQueueStorage.ts:132-134](file://src/lib/stagedQueueStorage.ts#L132-L134)
- [server.ts:156-178](file://server.ts#L156-L178)
- [server.ts:764-795](file://server.ts#L764-L795)
- [listQuery.ts:17-84](file://src/lib/listQuery.ts#L17-L84)
- [ListControls.tsx:17-200](file://src/components/ListControls.tsx#L17-L200)
- [imageUtils.ts:438-452](file://src/lib/imageUtils.ts#L438-L452)

## Conclusion
These utilities provide a robust foundation for binder cover intake and consistent list management:
- The API client standardizes requests, responses, and error handling with enhanced query parameter support.
- Image utilities streamline compression, QR handling, sample generation, user feedback, and efficient timestamp formatting.
- Staged queue storage ensures durability and consistency across sessions.
- List filtering and sorting utilities provide consistent search, sort, and filter functionality across all views with stable, locale-aware comparisons.
- ListControls component library offers reusable UI components for consistent user interfaces.
Together, they enable efficient, reliable batch operations and data management integrated seamlessly with React components.

[No sources needed since this section summarizes without analyzing specific files]