# Frontend Application

<cite>
**Referenced Files in This Document**
- [App.tsx](file://src/App.tsx)
- [main.tsx](file://src/main.tsx)
- [package.json](file://package.json)
- [README.md](file://README.md)
- [Sidebar.tsx](file://src/components/Sidebar.tsx)
- [BinderRegistryView.tsx](file://src/components/BinderRegistryView.tsx)
- [BatchScannerView.tsx](file://src/components/BatchScannerView.tsx)
- [QrLabelsView.tsx](file://src/components/QrLabelsView.tsx)
- [CirculationView.tsx](file://src/components/CirculationView.tsx)
- [ReportsView.tsx](file://src/components/ReportsView.tsx)
- [EngineView.tsx](file://src/components/EngineView.tsx)
- [BinderDetailDrawer.tsx](file://src/components/BinderDetailDrawer.tsx)
- [api.ts](file://src/lib/api.ts)
- [imageUtils.ts](file://src/lib/imageUtils.ts)
- [stagedQueueStorage.ts](file://src/lib/stagedQueueStorage.ts)
- [types.ts](file://src/types.ts)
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
This document explains the React frontend for a local binder registry with OCR-assisted intake. The application provides:
- A binder registry with search, filtering, sorting, and bulk actions
- Batch cover scanning with staged queue persistence
- QR label generation and pre-printed sticker reservation
- Circulation tracking and overdue management
- Shelf audits, categories, locations, and inventory reports
- Engine configuration, schema editing, classifier training, and lexicon rebuild

The UI is built with React 19, Tailwind CSS, Vite, and TypeScript. It communicates with a Node server that proxies requests to a Python OCR engine and persists data in SQLite.

## Project Structure
The frontend entry point renders the root `App` component, which owns navigation, global data loading, and view routing. Each major feature lives under `src/components`, shared utilities live under `src/lib`, and TypeScript types are centralized in `src/types.ts`.

```mermaid
graph TB
main["main.tsx"] --> app["App.tsx"]
app --> sidebar["Sidebar.tsx"]
app --> registry["BinderRegistryView.tsx"]
app --> scanner["BatchScannerView.tsx"]
app --> labels["QrLabelsView.tsx"]
app --> circulation["CirculationView.tsx"]
app --> reports["ReportsView.tsx"]
app --> engine["EngineView.tsx"]
app --> drawer["BinderDetailDrawer.tsx"]
registry --> api["lib/api.ts"]
scanner --> api
labels --> api
circulation --> api
reports --> api
engine --> api
drawer --> api
scanner --> storage["lib/stagedQueueStorage.ts"]
scanner --> utils["lib/imageUtils.ts"]
registry --> utils
circulation --> utils
reports --> utils
```

**Diagram sources**
- [main.tsx:1-6](file://src/main.tsx#L1-L6)
- [App.tsx:1-328](file://src/App.tsx#L1-L328)
- [Sidebar.tsx:1-189](file://src/components/Sidebar.tsx#L1-L189)
- [BinderRegistryView.tsx:1-548](file://src/components/BinderRegistryView.tsx#L1-L548)
- [BatchScannerView.tsx:1-800](file://src/components/BatchScannerView.tsx#L1-L800)
- [QrLabelsView.tsx:1-702](file://src/components/QrLabelsView.tsx#L1-L702)
- [CirculationView.tsx:1-233](file://src/components/CirculationView.tsx#L1-L233)
- [ReportsView.tsx:1-156](file://src/components/ReportsView.tsx#L1-L156)
- [EngineView.tsx:1-800](file://src/components/EngineView.tsx#L1-L800)
- [BinderDetailDrawer.tsx:1-671](file://src/components/BinderDetailDrawer.tsx#L1-L671)
- [api.ts:1-394](file://src/lib/api.ts#L1-L394)
- [imageUtils.ts:1-475](file://src/lib/imageUtils.ts#L1-L475)
- [stagedQueueStorage.ts:1-209](file://src/lib/stagedQueueStorage.ts#L1-L209)

**Section sources**
- [main.tsx:1-6](file://src/main.tsx#L1-L6)
- [App.tsx:1-328](file://src/App.tsx#L1-L328)
- [package.json:1-44](file://package.json#L1-L44)

## Core Components
- App: Root router, global state for binders/locations/categories, quick find modal, detail drawer, and view switching.
- Sidebar: Navigation groups, active view highlighting, mobile overlay, and counts for borrowed/overdue items.
- BinderRegistryView: Search, filters (status, category, cabinet), sort, table/grid views, CSV export, bulk relocate, batch scan entry, and label printing.
- BatchScannerView: Camera capture, hands-free auto-shutter, QR detection, staged queue persistence, duplicate checks, OCR submission, and commit flow.
- QrLabelsView: Indexed binder labels, sequential blank sticker reservation, range printing, and shelf-switch card printing.
- CirculationView: Borrowed/overdue lists, quick return, full movement ledger with action filter.
- ReportsView: KPIs, category breakdown, cabinet capacity bars, recent movements.
- EngineView: Schema editor, corpus stats, training, lexicon rebuild, token-gated writes.
- BinderDetailDrawer: Metadata edit, circulation actions, history timeline, delete confirmation, single-label print.

Key patterns:
- Centralized API client (`src/lib/api.ts`) with typed endpoints.
- Shared image utilities for compression, QR decode/generate, sample images, and CSV download.
- IndexedDB-backed staged queue for offline-safe batch intake.
- Responsive layout using Tailwind utility classes and grid/flex layouts.

**Section sources**
- [App.tsx:1-328](file://src/App.tsx#L1-L328)
- [Sidebar.tsx:1-189](file://src/components/Sidebar.tsx#L1-L189)
- [BinderRegistryView.tsx:1-548](file://src/components/BinderRegistryView.tsx#L1-L548)
- [BatchScannerView.tsx:1-800](file://src/components/BatchScannerView.tsx#L1-L800)
- [QrLabelsView.tsx:1-702](file://src/components/QrLabelsView.tsx#L1-L702)
- [CirculationView.tsx:1-233](file://src/components/CirculationView.tsx#L1-L233)
- [ReportsView.tsx:1-156](file://src/components/ReportsView.tsx#L1-L156)
- [EngineView.tsx:1-800](file://src/components/EngineView.tsx#L1-L800)
- [BinderDetailDrawer.tsx:1-671](file://src/components/BinderDetailDrawer.tsx#L1-L671)
- [api.ts:1-394](file://src/lib/api.ts#L1-L394)
- [imageUtils.ts:1-475](file://src/lib/imageUtils.ts#L1-L475)
- [stagedQueueStorage.ts:1-209](file://src/lib/stagedQueueStorage.ts#L1-L209)

## Architecture Overview
The application follows a unidirectional data flow:
- Views render from props/state owned by `App` or their own components.
- Data fetching goes through `api.ts`, which wraps `fetch` and throws on non-OK responses.
- Heavy operations (OCR, QR decoding, image compression) run in the browser; results are persisted locally when needed.
- Print flows use `window.print()` with dedicated print-only areas.

```mermaid
sequenceDiagram
participant User as "User"
participant View as "BatchScannerView"
participant Utils as "imageUtils"
participant Storage as "stagedQueueStorage"
participant API as "api.ts"
participant Server as "Node Server"
participant Engine as "OCR Engine"
User->>View : Capture / Upload Cover
View->>Utils : compressCoverImage()
Utils-->>View : CompressedImage
View->>Storage : saveStagedQueue(items, pendingQrTempId)
View->>API : extractCoverOcr(imageBase64, mimeType)
API->>Server : POST /api/engine/process
Server->>Engine : OCR pipeline
Engine-->>Server : OcrExtractionResult
Server-->>API : JSON result
API-->>View : OcrExtractionResult
View->>Storage : saveStagedQueue(updated items)
User->>View : Commit Batch
View->>API : commitBatch(items, operatorName)
API->>Server : POST /api/binders/batch
Server-->>API : { count, binders }
API-->>View : Result
```

**Diagram sources**
- [BatchScannerView.tsx:1-800](file://src/components/BatchScannerView.tsx#L1-L800)
- [imageUtils.ts:1-475](file://src/lib/imageUtils.ts#L1-L475)
- [stagedQueueStorage.ts:1-209](file://src/lib/stagedQueueStorage.ts#L1-L209)
- [api.ts:1-394](file://src/lib/api.ts#L1-L394)

## Detailed Component Analysis

### App Router and Global State
Responsibilities:
- Manage active view, mobile menu, and global data stores (binders, locations, categories).
- Load reference data and filtered binders with debounced filter changes.
- Provide Quick Find modal and Binder Detail Drawer across views.
- Route to specific views based on `activeView`.

State management:
- Local component state for UI toggles and selections.
- Derived counts via `useMemo` for borrowed and overdue totals.
- Keyboard shortcuts for Quick Find.

```mermaid
flowchart TD
Start(["App mount"]) --> LoadRef["Load reference data<br/>locations, categories, binders"]
LoadRef --> Render["Render Sidebar + Header"]
Render --> Switch{"activeView"}
Switch --> |binders| Registry["BinderRegistryView"]
Switch --> |batch-scanner| Scanner["BatchScannerView"]
Switch --> |ocr-training| Engine["EngineView"]
Switch --> |qr-scanner| QrScan["QrScannerView"]
Switch --> |locations| Locations["LocationsView"]
Switch --> |categories| Categories["CategoriesView"]
Switch --> |circulation| Circ["CirculationView"]
Switch --> |audits| Audits["AuditsView"]
Switch --> |labels| Labels["QrLabelsView"]
Switch --> |reports| Reports["ReportsView"]
Registry --> Drawer["BinderDetailDrawer"]
Scanner --> Drawer
```

**Diagram sources**
- [App.tsx:1-328](file://src/App.tsx#L1-L328)

**Section sources**
- [App.tsx:1-328](file://src/App.tsx#L1-L328)

### Sidebar Navigation
Responsibilities:
- Grouped navigation sections with icons and counts.
- Active item highlighting and mobile overlay behavior.
- Accessibility attributes for focus rings and labels.

Design notes:
- Uses consistent button styles and responsive hiding on small screens.
- Passes `totalBinders`, `borrowedCount`, and `overdueCount` into the sidebar.

**Section sources**
- [Sidebar.tsx:1-189](file://src/components/Sidebar.tsx#L1-L189)

### Binder Registry View
Responsibilities:
- Search input, expandable filters (status, category, cabinet), sort toggle, table/grid modes.
- Bulk selection, CSV export, bulk relocate, batch scan entry, and label printing.
- Status indicators and cover thumbnails.

Data flow:
- Receives `binders`, `locations`, `categories` from `App`.
- Calls `api.bulkRelocate` and `downloadCsv` for actions.

Accessibility:
- Descriptive aria-labels on inputs and buttons.
- Keyboard-friendly controls and visible focus states.

**Section sources**
- [BinderRegistryView.tsx:1-548](file://src/components/BinderRegistryView.tsx#L1-L548)
- [imageUtils.ts:458-475](file://src/lib/imageUtils.ts#L458-L475)

### Batch Scanner View
Responsibilities:
- Hands-Free and Standard intake modes.
- Camera lifecycle, motion stability, auto-shutter phases, and manual snap.
- QR detection from video frames and uploaded files.
- Staging items, OCR submission, duplicate checks, and batch commit.
- Persistent staged queue via IndexedDB.

Key behaviors:
- Preloads engine models before first scan.
- Concurrency controlled by engine config.
- Robust QR decoding at multiple resolutions.
- Audio feedback for success/warning/shelf switch.

```mermaid
stateDiagram-v2
[*] --> Idle
Idle --> WaitingSwap : "start camera"
WaitingSwap --> MotionDetected : "motion stable"
MotionDetected --> Settling : "settle timer"
Settling --> Captured : "capture frame"
Captured --> AwaitingQR : "require sticker follow-up"
AwaitingQR --> Captured : "QR linked or skipped"
Captured --> Queued : "stage item"
Queued --> Scanning : "submit OCR"
Scanning --> Ready : "result stored"
Scanning --> Error : "failure"
Ready --> Committed : "commit batch"
Committed --> [*]
```

**Diagram sources**
- [BatchScannerView.tsx:1-800](file://src/components/BatchScannerView.tsx#L1-L800)

**Section sources**
- [BatchScannerView.tsx:1-800](file://src/components/BatchScannerView.tsx#L1-L800)
- [stagedQueueStorage.ts:1-209](file://src/lib/stagedQueueStorage.ts#L1-L209)
- [imageUtils.ts:1-475](file://src/lib/imageUtils.ts#L1-L475)

### QR Labels View
Responsibilities:
- Three tabs: indexed binder labels, pre-print blank stickers, shelf-switch cards.
- Reserve sequential stickers, range printing, and print preview.
- Highlights new stickers and shows pool deltas.

Print flow:
- Queues `window.print()` after a short delay to ensure DOM repaint.
- Uses `print-only-area` sections for clean output.

**Section sources**
- [QrLabelsView.tsx:1-702](file://src/components/QrLabelsView.tsx#L1-L702)

### Circulation View
Responsibilities:
- Shows currently checked-out or overdue binders.
- Quick return to home location.
- Full movement ledger with action filter.

Overdue logic:
- Uses `isBinderOverdue` helper to compute overdue status.

**Section sources**
- [CirculationView.tsx:1-233](file://src/components/CirculationView.tsx#L1-L233)
- [imageUtils.ts:452-456](file://src/lib/imageUtils.ts#L452-L456)

### Reports View
Responsibilities:
- KPI strip (total binders, on shelf, checked out, missing).
- Category distribution bars and cabinet capacity bars.
- Recent desk circulation activity list.

Data source:
- Single call to `getReports` and derived metrics.

**Section sources**
- [ReportsView.tsx:1-156](file://src/components/ReportsView.tsx#L1-L156)

### Engine View
Responsibilities:
- OCR document schema editor with validation and duplication checks.
- Corpus summary, training, and lexicon rebuild gated by token.
- Engine configuration display without cold-loading models.

Validation highlights:
- Reserved field keys protection.
- Key normalization and uniqueness enforcement.
- Unsaved changes warning on page leave.

**Section sources**
- [EngineView.tsx:1-800](file://src/components/EngineView.tsx#L1-L800)

### Binder Detail Drawer
Responsibilities:
- Loads binder details and circulation logs.
- Edit metadata fields and custom metadata per schema.
- Perform borrow/return/relocate/marked-missing actions.
- Delete binder with confirmation.
- Print single QR label.

Flow:
- Opens when a binder is selected from any view.
- Refreshes parent data on update.

**Section sources**
- [BinderDetailDrawer.tsx:1-671](file://src/components/BinderDetailDrawer.tsx#L1-L671)

## Dependency Analysis
High-level dependencies:
- All views depend on `api.ts` for network calls.
- Image-heavy features depend on `imageUtils.ts`.
- Batch intake depends on `stagedQueueStorage.ts` for persistence.
- Types are centralized in `types.ts` and consumed across components.

```mermaid
graph LR
App["App.tsx"] --> Api["api.ts"]
Registry["BinderRegistryView.tsx"] --> Api
Scanner["BatchScannerView.tsx"] --> Api
Scanner --> Storage["stagedQueueStorage.ts"]
Scanner --> Utils["imageUtils.ts"]
Labels["QrLabelsView.tsx"] --> Api
Circulation["CirculationView.tsx"] --> Api
Circulation --> Utils
Reports["ReportsView.tsx"] --> Api
Reports --> Utils
Engine["EngineView.tsx"] --> Api
Drawer["BinderDetailDrawer.tsx"] --> Api
Types["types.ts"] --> App
Types --> Api
Types --> Components["All Components"]
```

**Diagram sources**
- [App.tsx:1-328](file://src/App.tsx#L1-L328)
- [BinderRegistryView.tsx:1-548](file://src/components/BinderRegistryView.tsx#L1-L548)
- [BatchScannerView.tsx:1-800](file://src/components/BatchScannerView.tsx#L1-L800)
- [QrLabelsView.tsx:1-702](file://src/components/QrLabelsView.tsx#L1-L702)
- [CirculationView.tsx:1-233](file://src/components/CirculationView.tsx#L1-L233)
- [ReportsView.tsx:1-156](file://src/components/ReportsView.tsx#L1-L156)
- [EngineView.tsx:1-800](file://src/components/EngineView.tsx#L1-L800)
- [BinderDetailDrawer.tsx:1-671](file://src/components/BinderDetailDrawer.tsx#L1-L671)
- [api.ts:1-394](file://src/lib/api.ts#L1-L394)
- [imageUtils.ts:1-475](file://src/lib/imageUtils.ts#L1-L475)
- [stagedQueueStorage.ts:1-209](file://src/lib/stagedQueueStorage.ts#L1-L209)
- [types.ts:1-281](file://src/types.ts#L1-L281)

**Section sources**
- [api.ts:1-394](file://src/lib/api.ts#L1-L394)
- [types.ts:1-281](file://src/types.ts#L1-L281)

## Performance Considerations
- Debounced filtering: Filter changes trigger a delayed load to avoid excessive requests.
- Memoization: `useMemo` computes derived counts and filtered sets efficiently.
- Image handling: Compression caps dimensions and quality; QR decoding tries multiple sizes to improve reliability.
- Concurrency: OCR concurrency is read from engine config and capped to protect Paddle sessions.
- IndexedDB batching: Queue writes are coalesced and only persist when there are actual changes.
- Print optimization: Short delay before `window.print()` ensures DOM repaint for accurate snapshots.
- Large datasets: Use server-side filtering/sorting where possible; keep client-side computations minimal.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and remedies:
- Staged queue storage blocked: Another tab may hold the database; close it or clear site data.
- Camera unavailable: Check permissions and ensure HTTPS context if required by the browser.
- Engine warmup failure: Verify engine host URL and model availability; retry warmup.
- QR decode failures: Try different lighting/angle; the scanner attempts multiple resolutions automatically.
- Training/token errors: Ensure `OCR_TRAINING_TOKEN` is set and valid; token-gated endpoints require it.
- CSV export empty: Confirm selection or default to all binders when none selected.

Error surfaces:
- API wrapper throws descriptive errors on non-OK responses.
- Views show inline error banners and disabled states during in-flight operations.
- IndexedDB errors surface as notices in the batch scanner.

**Section sources**
- [api.ts:17-30](file://src/lib/api.ts#L17-L30)
- [stagedQueueStorage.ts:24-59](file://src/lib/stagedQueueStorage.ts#L24-L59)
- [BatchScannerView.tsx:295-315](file://src/components/BatchScannerView.tsx#L295-L315)

## Conclusion
The frontend delivers a robust, accessible, and responsive records-room workflow. It separates concerns cleanly between views, shared utilities, and a typed API client. The staged queue ensures safe batch intake even across reloads, while the engine integration remains transparent behind simple, well-documented endpoints. For large-scale usage, prioritize server-side filtering, keep client-side computations memoized, and leverage the existing image and QR utilities to maintain performance and reliability.

[No sources needed since this section summarizes without analyzing specific files]