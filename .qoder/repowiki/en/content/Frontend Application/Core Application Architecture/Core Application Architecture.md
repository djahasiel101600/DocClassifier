# Core Application Architecture

<cite>
**Referenced Files in This Document**
- [App.tsx](file://src/App.tsx)
- [main.tsx](file://src/main.tsx)
- [types.ts](file://src/types.ts)
- [api.ts](file://src/lib/api.ts)
- [stagedQueueStorage.ts](file://src/lib/stagedQueueStorage.ts)
- [imageUtils.ts](file://src/lib/imageUtils.ts)
- [Sidebar.tsx](file://src/components/Sidebar.tsx)
- [QuickFindModal.tsx](file://src/components/QuickFindModal.tsx)
- [BinderRegistryView.tsx](file://src/components/BinderRegistryView.tsx)
- [BatchScannerView.tsx](file://src/components/BatchScannerView.tsx)
- [BinderDetailDrawer.tsx](file://src/components/BinderDetailDrawer.tsx)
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
This document explains the core React application architecture for a physical binder registry and batch OCR intake system. It covers the main App component, state management patterns, view routing, navigation with NavSection types, global data flow, staged queue storage for batch operations, API client integration, error handling, keyboard shortcuts, responsive design, and performance techniques for large datasets.

## Project Structure
The frontend is a single-page React application rooted at `src/main.tsx`, which renders the top-level `App` component. The app organizes views as sibling components rendered conditionally by `activeView`. Shared types live in `src/types.ts`. Network access is centralized in `src/lib/api.ts`. Batch scanning uses an IndexedDB-backed staged queue from `src/lib/stagedQueueStorage.ts`. UI helpers, QR parsing, image compression, and audio feedback are provided by `src/lib/imageUtils.ts`. Navigation is implemented by `src/components/Sidebar.tsx`.

```mermaid
graph TB
Main["main.tsx"] --> App["App.tsx"]
App --> Sidebar["components/Sidebar.tsx"]
App --> Views["Conditional Views<br/>BinderRegistryView / BatchScannerView / ..."]
App --> QuickFind["components/QuickFindModal.tsx"]
App --> Detail["components/BinderDetailDrawer.tsx"]
Views --> Api["lib/api.ts"]
Batch["components/BatchScannerView.tsx"] --> Queue["lib/stagedQueueStorage.ts"]
Batch --> Utils["lib/imageUtils.ts"]
Detail --> Api
QuickFind --> Api
```

**Diagram sources**
- [main.tsx:1-6](file://src/main.tsx#L1-L6)
- [App.tsx:1-328](file://src/App.tsx#L1-L328)
- [Sidebar.tsx:1-189](file://src/components/Sidebar.tsx#L1-L189)
- [QuickFindModal.tsx:1-137](file://src/components/QuickFindModal.tsx#L1-L137)
- [BinderRegistryView.tsx:1-548](file://src/components/BinderRegistryView.tsx#L1-L548)
- [BatchScannerView.tsx:1-800](file://src/components/BatchScannerView.tsx#L1-L800)
- [BinderDetailDrawer.tsx:1-671](file://src/components/BinderDetailDrawer.tsx#L1-L671)
- [api.ts:1-394](file://src/lib/api.ts#L1-L394)
- [stagedQueueStorage.ts:1-209](file://src/lib/stagedQueueStorage.ts#L1-L209)
- [imageUtils.ts:1-475](file://src/lib/imageUtils.ts#L1-L475)

**Section sources**
- [main.tsx:1-6](file://src/main.tsx#L1-L6)
- [App.tsx:1-328](file://src/App.tsx#L1-L328)

## Core Components
- App: Root component managing active view, global binders/locations/categories, search/sort/filter state, quick find modal, detail drawer, and global keyboard shortcuts.
- Sidebar: Navigation grouped into sections using `NavSection` type; supports mobile overlay menu.
- BinderRegistryView: Registry table/grid with search, filters, sort, CSV export, bulk relocate, and label printing.
- BatchScannerView: Hands-free or manual cover capture, QR detection, OCR staging, duplicate checks, batch commit, and persistent queue.
- BinderDetailDrawer: Binder inspector with metadata editing, circulation actions, history timeline, and delete confirmation.
- QuickFindModal: Global quick search triggered by Ctrl/Cmd+K.

Key responsibilities:
- Centralized data loading and error display in App.
- View-specific state in each view component.
- API calls through a typed client.
- Persistent staged queue via IndexedDB.

**Section sources**
- [App.tsx:20-328](file://src/App.tsx#L20-L328)
- [Sidebar.tsx:16-189](file://src/components/Sidebar.tsx#L16-L189)
- [BinderRegistryView.tsx:20-548](file://src/components/BinderRegistryView.tsx#L20-L548)
- [BatchScannerView.tsx:38-800](file://src/components/BatchScannerView.tsx#L38-L800)
- [BinderDetailDrawer.tsx:21-671](file://src/components/BinderDetailDrawer.tsx#L21-L671)
- [QuickFindModal.tsx:8-137](file://src/components/QuickFindModal.tsx#L8-L137)

## Architecture Overview
The application follows a parent-driven state model:
- App holds global data (binders, locations, categories), filter/sort state, and view routing.
- Child views receive props and emit callbacks to update App state.
- API client abstracts HTTP requests and errors.
- Staged queue persists batch items across reloads using IndexedDB.
- Keyboard shortcuts and modals are managed at the root level.

```mermaid
sequenceDiagram
participant User as "User"
participant App as "App.tsx"
participant Sidebar as "Sidebar.tsx"
participant View as "Active View"
participant Api as "lib/api.ts"
participant Storage as "stagedQueueStorage.ts"
User->>Sidebar : Click nav item
Sidebar-->>App : onSelectView(view)
App->>App : setActiveView(view)
App->>Api : getBinders(params)
Api-->>App : Binder[]
App->>View : pass filtered data + handlers
Note over View : Renders table/grid or scanner
User->>View : Capture/scan cover
View->>Storage : saveStagedQueue(items, pendingQrTempId)
Storage-->>View : persisted
View->>Api : commitBatch(items, operatorName)
Api-->>View : created binders
View-->>App : onBatchCommitted(created, openLabels)
App->>App : refreshAll()
```

**Diagram sources**
- [App.tsx:34-123](file://src/App.tsx#L34-L123)
- [Sidebar.tsx:86-89](file://src/components/Sidebar.tsx#L86-L89)
- [BinderRegistryView.tsx:104-155](file://src/components/BinderRegistryView.tsx#L104-L155)
- [BatchScannerView.tsx:241-377](file://src/components/BatchScannerView.tsx#L241-L377)
- [api.ts:161-248](file://src/lib/api.ts#L161-L248)
- [stagedQueueStorage.ts:115-209](file://src/lib/stagedQueueStorage.ts#L115-L209)

## Detailed Component Analysis

### App Component
Responsibilities:
- Manages `activeView`, `mobileMenuOpen`, global data stores (`allBinders`, `filteredBinders`, `locations`, `categories`), and filter/sort state.
- Loads reference data and filtered binders via API.
- Debounces filter changes before refetching.
- Provides global keyboard shortcut handler for Ctrl/Cmd+K and Escape.
- Computes derived counts for borrowed and overdue binders.
- Routes to views based on `activeView`.
- Controls Quick Find modal and Binder Detail Drawer.

Navigation and titles:
- `VIEW_TITLES` maps `NavSection` to human-readable page titles shown in the header breadcrumb.

Keyboard shortcuts:
- Global listener toggles Quick Find modal on Ctrl/Cmd+K and closes it on Escape.

Responsive layout:
- Uses Tailwind classes for full-height flex layout, hidden sidebar on small screens, and mobile menu toggle.

Error handling:
- Displays `loadError` banner when API calls fail.

```mermaid
flowchart TD
Start(["App Mount"]) --> LoadRef["Load Locations, Categories, Binders"]
LoadRef --> SetData["Set allBinders, locations, categories"]
SetData --> FilterTimer["Debounce filter change"]
FilterTimer --> FetchFiltered["Fetch filtered binders"]
FetchFiltered --> Render["Render active view"]
Render --> Shortcuts{"Ctrl/Cmd+K?"}
Shortcuts --> |Yes| ToggleQuick["Toggle QuickFindModal"]
Shortcuts --> |No| Idle["Idle"]
ToggleQuick --> Idle
```

**Diagram sources**
- [App.tsx:34-123](file://src/App.tsx#L34-L123)
- [App.tsx:149-328](file://src/App.tsx#L149-L328)

**Section sources**
- [App.tsx:20-123](file://src/App.tsx#L20-L123)
- [App.tsx:149-328](file://src/App.tsx#L149-L328)

### Navigation System and Sidebar
- `NavSection` defines all supported views: binders, batch-scanner, ocr-training, qr-scanner, locations, categories, circulation, overdue, audits, labels, reports.
- Sidebar groups navigation items under headings and shows counts/alerts for borrowed and overdue items.
- Mobile menu is controlled by `mobileOpen` and overlays the screen on small breakpoints.

```mermaid
classDiagram
class Sidebar {
+activeView : NavSection
+onSelectView(view) : void
+totalBinders : number
+overdueCount : number
+borrowedCount : number
+mobileOpen : boolean
+onCloseMobile() : void
}
class NavSection {
<<enum>>
+binders
+batch-scanner
+ocr-training
+qr-scanner
+locations
+categories
+circulation
+overdue
+audits
+labels
+reports
}
Sidebar --> NavSection : "uses"
```

**Diagram sources**
- [Sidebar.tsx:16-89](file://src/components/Sidebar.tsx#L16-L89)
- [Sidebar.tsx:173-188](file://src/components/Sidebar.tsx#L173-L188)

**Section sources**
- [Sidebar.tsx:16-189](file://src/components/Sidebar.tsx#L16-L189)

### View Routing and Title Mapping
- `VIEW_TITLES` maps each `NavSection` to a user-facing title displayed in the header.
- Conditional rendering selects the correct view component based on `activeView`.
- Special handling clears label seed IDs when navigating away from the labels view.

```mermaid
flowchart TD
A["activeView"] --> B{"Which view?"}
B --> |binders| C["BinderRegistryView"]
B --> |batch-scanner| D["BatchScannerView"]
B --> |ocr-training| E["EngineView"]
B --> |qr-scanner| F["QrScannerView"]
B --> |locations| G["LocationsView"]
B --> |categories| H["CategoriesView"]
B --> |circulation| I["CirculationView"]
B --> |overdue| I
B --> |audits| J["AuditsView"]
B --> |labels| K["QrLabelsView"]
B --> |reports| L["ReportsView"]
```

**Diagram sources**
- [App.tsx:20-32](file://src/App.tsx#L20-L32)
- [App.tsx:218-304](file://src/App.tsx#L218-L304)

**Section sources**
- [App.tsx:20-32](file://src/App.tsx#L20-L32)
- [App.tsx:218-304](file://src/App.tsx#L218-L304)

### Staged Queue Storage Mechanism
Purpose:
- Persist batch scan items and optional pending QR temp ID across browser reloads using IndexedDB.

Key behaviors:
- Opens a database with two object stores: items and queue metadata.
- Validates stored items against `BatchStagedItem` shape before restoring.
- Normalizes scanning state back to queued on restore.
- Writes only changed items and metadata to minimize writes.
- Serializes writes using a promise chain to avoid concurrent transactions.

```mermaid
flowchart TD
Start(["saveStagedQueue(items, pendingQrTempId)"]) --> Snapshot["Snapshot items"]
Snapshot --> Diff["Compute changed/removed/metadata diff"]
Diff --> NoChange{"Any changes?"}
NoChange --> |No| End(["Return"])
NoChange --> |Yes| Tx["Open readwrite transaction"]
Tx --> PutItems["Put changed items"]
PutItems --> DeleteRemoved["Delete removed items"]
DeleteRemoved --> PutMeta["Put metadata if changed"]
PutMeta --> Commit["Await transaction complete"]
Commit --> UpdateCache["Update in-memory Map and pending id"]
UpdateCache --> End
```

**Diagram sources**
- [stagedQueueStorage.ts:115-209](file://src/lib/stagedQueueStorage.ts#L115-L209)

**Section sources**
- [stagedQueueStorage.ts:1-209](file://src/lib/stagedQueueStorage.ts#L1-L209)

### API Client Integration Patterns
- Centralized `request<T>` helper sets JSON headers, parses response, and throws descriptive errors for non-ok responses.
- Typed endpoints for binders, locations, categories, circulation, audits, reports, engine configuration, training, and sticker reservation.
- Query parameters are built safely with `URLSearchParams`.
- Batch operations include duplicate checking and committed result mapping.

```mermaid
sequenceDiagram
participant View as "BatchScannerView"
participant Api as "api.ts"
participant Server as "Backend"
View->>Api : checkBatchDuplicates(items)
Api->>Server : POST /api/binders/check-duplicates
Server-->>Api : { matches }
Api-->>View : matches
View->>Api : commitBatch(items, operatorName)
Api->>Server : POST /api/binders/batch
Server-->>Api : { count, binders }
Api-->>View : created binders
```

**Diagram sources**
- [api.ts:17-30](file://src/lib/api.ts#L17-L30)
- [api.ts:207-248](file://src/lib/api.ts#L207-L248)

**Section sources**
- [api.ts:17-30](file://src/lib/api.ts#L17-L30)
- [api.ts:161-248](file://src/lib/api.ts#L161-L248)

### Error Handling Strategies
- API layer throws errors with server messages or status codes.
- App displays a red banner for load errors.
- Batch scanner surfaces storage errors and warmup failures.
- Detail drawer shows per-action errors and confirms destructive actions.

Examples:
- App catches fetch errors during reference data and filtered binder loads.
- Staged queue storage rejects on blocked or failed transactions and exposes user-friendly messages.
- Batch scanner logs engine warmup failures and prevents cold-start scans.

**Section sources**
- [App.tsx:59-93](file://src/App.tsx#L59-L93)
- [App.tsx:212-216](file://src/App.tsx#L212-L216)
- [stagedQueueStorage.ts:24-58](file://src/lib/stagedQueueStorage.ts#L24-L58)
- [BatchScannerView.tsx:297-315](file://src/components/BatchScannerView.tsx#L297-L315)
- [BinderDetailDrawer.tsx:101-164](file://src/components/BinderDetailDrawer.tsx#L101-L164)

### Keyboard Shortcuts Implementation
- Global keydown listener in App handles Ctrl/Cmd+K to toggle Quick Find modal and Escape to close it.
- Quick Find modal focuses input on open and debounces API search.

```mermaid
sequenceDiagram
participant User as "User"
participant Window as "window"
participant App as "App.tsx"
participant Modal as "QuickFindModal.tsx"
User->>Window : Press Ctrl/Cmd+K
Window->>App : keydown event
App->>App : setQuickFindOpen(!prev)
App->>Modal : open={true}
Modal->>Modal : focus input
User->>Modal : Type query
Modal->>Api : getBinders({ search })
Api-->>Modal : results
Modal-->>App : onSelectBinder(binder)
```

**Diagram sources**
- [App.tsx:111-123](file://src/App.tsx#L111-L123)
- [QuickFindModal.tsx:14-48](file://src/components/QuickFindModal.tsx#L14-L48)

**Section sources**
- [App.tsx:111-123](file://src/App.tsx#L111-L123)
- [QuickFindModal.tsx:14-48](file://src/components/QuickFindModal.tsx#L14-L48)

### Responsive Design Patterns
- Sidebar hides on small screens and appears as an overlay when `mobileOpen` is true.
- Header includes a hamburger button to open the mobile menu.
- Grid layouts adapt columns based on breakpoints.
- Utility classes control spacing, typography, and print styles.

**Section sources**
- [Sidebar.tsx:173-188](file://src/components/Sidebar.tsx#L173-L188)
- [App.tsx:150-210](file://src/App.tsx#L150-L210)
- [BinderRegistryView.tsx:522-544](file://src/components/BinderRegistryView.tsx#L522-L544)

### Performance Optimization Techniques for Large Datasets
- Debounced filter queries prevent excessive network calls.
- Derived counts use `useMemo` to avoid recomputation.
- Image compression reduces payload size for OCR uploads.
- Batch scanner limits OCR concurrency based on engine config and throttles captures.
- Staged queue write batching minimizes IndexedDB transactions.
- CSV export operates on selected rows to reduce memory pressure.

**Section sources**
- [App.tsx:104-109](file://src/App.tsx#L104-L109)
- [App.tsx:125-133](file://src/App.tsx#L125-L133)
- [imageUtils.ts:12-47](file://src/lib/imageUtils.ts#L12-L47)
- [BatchScannerView.tsx:165-168](file://src/components/BatchScannerView.tsx#L165-L168)
- [BatchScannerView.tsx:241-258](file://src/components/BatchScannerView.tsx#L241-L258)
- [stagedQueueStorage.ts:156-209](file://src/lib/stagedQueueStorage.ts#L156-L209)
- [BinderRegistryView.tsx:104-139](file://src/components/BinderRegistryView.tsx#L104-L139)

## Dependency Analysis
High-level dependencies:
- App depends on Sidebar, QuickFindModal, BinderDetailDrawer, and view components.
- Views depend on api.ts for data operations.
- BatchScannerView depends on stagedQueueStorage.ts and imageUtils.ts.
- Types define shared contracts across components and API payloads.

```mermaid
graph LR
App["App.tsx"] --> Sidebar["Sidebar.tsx"]
App --> QF["QuickFindModal.tsx"]
App --> BRV["BinderRegistryView.tsx"]
App --> BSV["BatchScannerView.tsx"]
App --> BDD["BinderDetailDrawer.tsx"]
BRV --> Api["api.ts"]
BSV --> Api
BSV --> Sqs["stagedQueueStorage.ts"]
BSV --> Img["imageUtils.ts"]
BDD --> Api
QF --> Api
AllTypes["types.ts"] --> App
AllTypes --> Api
AllTypes --> BSV
```

**Diagram sources**
- [App.tsx:1-18](file://src/App.tsx#L1-L18)
- [api.ts:1-15](file://src/lib/api.ts#L1-L15)
- [stagedQueueStorage.ts:1-1](file://src/lib/stagedQueueStorage.ts#L1-L1)
- [imageUtils.ts:1-2](file://src/lib/imageUtils.ts#L1-L2)
- [types.ts:1-281](file://src/types.ts#L1-L281)

**Section sources**
- [App.tsx:1-18](file://src/App.tsx#L1-L18)
- [api.ts:1-15](file://src/lib/api.ts#L1-L15)
- [stagedQueueStorage.ts:1-1](file://src/lib/stagedQueueStorage.ts#L1-L1)
- [imageUtils.ts:1-2](file://src/lib/imageUtils.ts#L1-L2)
- [types.ts:1-281](file://src/types.ts#L1-L281)

## Performance Considerations
- Prefer server-side filtering and sorting where possible; the API supports search, status, category, cabinet, sort fields, and direction.
- Keep images compressed before upload; use `compressCoverImage` and `captureVideoFrame`.
- Limit OCR concurrency based on engine configuration to avoid overwhelming the backend.
- Use memoization for derived values like counts and computed lists.
- Avoid unnecessary re-renders by passing stable callbacks and minimizing prop churn.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- Unable to reach server: App shows a red banner with the error message from the API layer.
- Camera unavailable: Batch scanner displays a camera error message and suggests checking permissions.
- Staged queue not restored: Storage error indicates IndexedDB is blocked or invalid data was found; keep the tab open and resolve storage constraints.
- Engine warmup failure: Warmup state switches to error with a message; retry after ensuring the engine host is reachable.
- Bulk relocate fails: Error is captured and displayed inline; verify target location selection and try again.

**Section sources**
- [App.tsx:59-93](file://src/App.tsx#L59-L93)
- [App.tsx:212-216](file://src/App.tsx#L212-L216)
- [BatchScannerView.tsx:431-473](file://src/components/BatchScannerView.tsx#L431-L473)
- [BatchScannerView.tsx:297-315](file://src/components/BatchScannerView.tsx#L297-L315)
- [stagedQueueStorage.ts:24-58](file://src/lib/stagedQueueStorage.ts#L24-L58)
- [BinderRegistryView.tsx:141-155](file://src/components/BinderRegistryView.tsx#L141-L155)

## Conclusion
The application centers around a clear parent-child state model with a typed API client and robust error handling. Navigation is driven by `NavSection` and mapped to view titles. Batch scanning leverages a persistent staged queue and configurable OCR concurrency. Keyboard shortcuts and responsive patterns improve usability across devices. For large datasets, server-side filtering, image compression, memoization, and write batching help maintain responsiveness.

[No sources needed since this section summarizes without analyzing specific files]