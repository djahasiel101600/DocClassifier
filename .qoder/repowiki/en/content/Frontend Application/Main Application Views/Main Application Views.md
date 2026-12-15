# Main Application Views

<cite>
**Referenced Files in This Document**
- [BatchScannerView.tsx](file://src/components/BatchScannerView.tsx)
- [BinderRegistryView.tsx](file://src/components/BinderRegistryView.tsx)
- [QrLabelsView.tsx](file://src/components/QrLabelsView.tsx)
- [CirculationView.tsx](file://src/components/CirculationView.tsx)
- [ReportsView.tsx](file://src/components/ReportsView.tsx)
- [EngineView.tsx](file://src/components/EngineView.tsx)
- [ListControls.tsx](file://src/components/ListControls.tsx)
- [listQuery.ts](file://src/lib/listQuery.ts)
- [listSort.ts](file://src/lib/listSort.ts)
- [api.ts](file://src/lib/api.ts)
- [types.ts](file://src/types.ts)
</cite>

## Update Summary

The main views now share a consistent filtering and sorting pattern. Batch Scanner, Binder Registry, QR Labels, Circulation, Reports, and Engine views use `ListToolbar`, `SortSelect`, and `SortableTh` from `ListControls`, while client-side lists rely on `matchesSearch`, `sortRows`, and `flipSort` from `listQuery`. Server-facing sort columns are defined once in `listSort` so the UI and backend stay aligned.

## Table of Contents

1. [Introduction](#introduction)
2. [Project Structure](#project-structure)
3. [Core Components](#core-components)
4. [Architecture Overview](#architecture-overview)
5. [Shared Filtering and Sorting Layer](#shared-filtering-and-sorting-layer)
6. [Detailed Component Analysis](#detailed-component-analysis)
7. [Dependency Analysis](#dependency-analysis)
8. [Performance Considerations](#performance-considerations)
9. [Troubleshooting Guide](#troubleshooting-guide)
10. [Conclusion](#conclusion)

## Introduction

The main application views form the operator-facing layer of a physical document classification and circulation system. Each view owns a specific workflow:

- **Batch Scanner View** captures binder cover images, detects QR stickers, runs OCR, stages items locally, checks for duplicates, and commits binders to the backend.
- **Binder Registry View** lists, filters, sorts, selects, exports, relocates, and previews printed labels for cataloged binders.
- **QR Labels View** prints indexed binder labels, reserves sequential blank sticker codes, and prints shelf-switch cards.
- **Circulation View** tracks borrowed and overdue binders and shows the full movement ledger.
- **Reports View** displays inventory totals, category distribution, cabinet capacity, and recent desk activity.
- **Engine View** manages OCR document schemas, training tokens, corpus statistics, lexicon rebuilding, and classifier refinement.

All views share a common API client, TypeScript type layer, shared list controls, and reusable filtering and sorting utilities. The documentation below explains each view’s props, state model, user interactions, filtering and sorting behavior, bulk operations, real-time updates, and backend integration.

## Project Structure

The relevant frontend code is organized by feature component under `src/components`, with shared data contracts in `src/types.ts`, HTTP helpers in `src/lib/api.ts`, list controls in `src/components/ListControls.tsx`, and filtering/sorting utilities in `src/lib/listQuery.ts` and `src/lib/listSort.ts`.

```mermaid
graph TB
Batch["BatchScannerView"] --> ListControls["ListControls"]
Registry["BinderRegistryView"] --> ListControls
Labels["QrLabelsView"] --> ListControls
Circulation["CirculationView"] --> ListControls
Reports["ReportsView"] --> ListControls
Engine["EngineView"] --> ListControls
ListControls --> ListQuery["listQuery"]
ListControls --> ListSort["listSort"]
Batch --> Api["API Client"]
Registry --> Api
Labels --> Api
Circulation --> Api
Reports --> Api
Engine --> Api
Api --> Types["Shared TypeScript Types"]
```

**Diagram sources**
- [BatchScannerView.tsx:33-46](file://src/components/BatchScannerView.tsx#L33-L46)
- [BinderRegistryView.tsx:16-18](file://src/components/BinderRegistryView.tsx#L16-L18)
- [QrLabelsView.tsx:15-17](file://src/components/QrLabelsView.tsx#L15-L17)
- [CirculationView.tsx:6-15](file://src/components/CirculationView.tsx#L6-L15)
- [ReportsView.tsx:6-7](file://src/components/ReportsView.tsx#L6-L7)
- [EngineView.tsx:38-45](file://src/components/EngineView.tsx#L38-L45)
- [ListControls.tsx:1-4](file://src/components/ListControls.tsx#L1-L4)
- [listQuery.ts:1-4](file://src/lib/listQuery.ts#L1-L4)
- [listSort.ts:1-3](file://src/lib/listSort.ts#L1-L3)
- [api.ts:1-16](file://src/lib/api.ts#L1-L16)
- [types.ts:1-32](file://src/types.ts#L1-L32)

**Section sources**
- [BatchScannerView.tsx:33-46](file://src/components/BatchScannerView.tsx#L33-L46)
- [BinderRegistryView.tsx:16-18](file://src/components/BinderRegistryView.tsx#L16-L18)
- [QrLabelsView.tsx:15-17](file://src/components/QrLabelsView.tsx#L15-L17)
- [CirculationView.tsx:6-15](file://src/components/CirculationView.tsx#L6-L15)
- [ReportsView.tsx:6-7](file://src/components/ReportsView.tsx#L6-L7)
- [EngineView.tsx:38-45](file://src/components/EngineView.tsx#L38-L45)
- [ListControls.tsx:1-200](file://src/components/ListControls.tsx#L1-L200)
- [listQuery.ts:1-84](file://src/lib/listQuery.ts#L1-L84)
- [listSort.ts:1-51](file://src/lib/listSort.ts#L1-L51)
- [api.ts:1-16](file://src/lib/api.ts#L1-L16)
- [types.ts:1-32](file://src/types.ts#L1-L32)

## Core Components

| View | Primary Responsibility | Key Props | Backend Integration |
|---|---|---|---|
| Batch Scanner | Capture, stage, OCR, duplicate check, commit | `locations`, `categories`, `onBatchCommitted` | Engine config, warmup, OCR extraction, batch commit, duplicate check |
| Binder Registry | List, filter, sort, select, export, relocate | Binders, locations, categories, search, filters, sort callbacks | Binder query, bulk relocate, CSV export utility |
| QR Labels | Print indexed labels, reserve blank stickers, print shelf cards | `binders`, `locations`, optional `initialSelectedIds` | Reserved sticker pool, reservation endpoint |
| Circulation | Borrowed/overdue list, quick return, movement ledger | `mode`, `binders`, selection callback, refresh callback | Circulation logs, circulate binder |
| Reports | Inventory KPIs, category breakdown, cabinet capacity, recent movements | None | Reports summary |
| Engine | Schema editor, training token, corpus stats, lexicon rebuild, classifier training | None | Schemas, engine config, corpus, training, lexicon |

**Section sources**
- [BatchScannerView.tsx:48-52](file://src/components/BatchScannerView.tsx#L48-L52)
- [BinderRegistryView.tsx:21-42](file://src/components/BinderRegistryView.tsx#L21-L42)
- [QrLabelsView.tsx:19-23](file://src/components/QrLabelsView.tsx#L19-L23)
- [CirculationView.tsx:17-22](file://src/components/CirculationView.tsx#L17-L22)
- [ReportsView.tsx:49-56](file://src/components/ReportsView.tsx#L49-L56)
- [EngineView.tsx:355-384](file://src/components/EngineView.tsx#L355-L384)
- [api.ts:96-393](file://src/lib/api.ts#L96-L393)

## Architecture Overview

Each view is a React component that reads props from its parent route or layout, maintains local UI state, calls `api.*` methods, and renders user controls. The API client wraps `fetch` and throws typed errors when responses are not successful. Shared list controls provide consistent search input, column headers, and sort dropdowns, while `listQuery` provides matching and ordering logic used across client-side lists.

```mermaid
sequenceDiagram
participant User as "Operator"
participant View as "Main View Component"
participant Controls as "ListControls"
participant Query as "listQuery"
participant Api as "API Client"
participant Server as "Backend API"
User->>View : Interact with UI
View->>Controls : Render search, filters, sort controls
View->>Query : matchesSearch / sortRows / flipSort
View->>Api : Call method such as getBinders, commitBatch, getCirculationLogs
Api->>Server : HTTP request with JSON body or query parameters
Server-->>Api : JSON response or error status
Api-->>View : Typed result or thrown Error
View->>View : Update local state, show notices, re-render
```

**Diagram sources**
- [ListControls.tsx:17-68](file://src/components/ListControls.tsx#L17-L68)
- [ListControls.tsx:79-109](file://src/components/ListControls.tsx#L79-L109)
- [ListControls.tsx:125-161](file://src/components/ListControls.tsx#L125-L161)
- [listQuery.ts:17-24](file://src/lib/listQuery.ts#L17-L24)
- [listQuery.ts:48-72](file://src/lib/listQuery.ts#L48-L72)
- [listQuery.ts:78-83](file://src/lib/listQuery.ts#L78-L83)
- [api.ts:17-30](file://src/lib/api.ts#L17-L30)
- [api.ts:161-173](file://src/lib/api.ts#L161-L173)
- [api.ts:223-248](file://src/lib/api.ts#L223-L248)
- [api.ts:349-352](file://src/lib/api.ts#L349-L352)
- [api.ts:390-392](file://src/lib/api.ts#L390-L392)

## Shared Filtering and Sorting Layer

The main views no longer implement ad hoc search and sort logic. Instead, they compose a small set of shared components and utilities.

### Shared UI Controls

`ListControls` exposes three reusable controls:

- `ListToolbar`: Search input, optional children such as filter dropdowns or sort controls, shown/total counts, and an optional clear-filters button.
- `SortSelect`: Column selector paired with an ascending/descending toggle.
- `SortableTh`: A table header cell that renders the active sort direction and forwards column clicks to the parent.

These controls accept controlled values such as `query`, `sortBy`, `sortDir`, `shown`, `total`, and `isFiltered`, so every view keeps ownership of its own state.

### Shared Utilities

`listQuery` defines:

- `SortDir` and `SortState`.
- `matchesSearch`, which returns true when the trimmed lowercase query appears in any provided field.
- `sortRows`, which maps rows through accessors, preserves original index for stable ordering, treats empty values as last, and returns a new array without mutating input.
- `flipSort`, which toggles direction for the current column and applies a default direction when switching columns.

`listSort` defines server-facing sort metadata for binders and circulation logs. It contains keys, labels, SQL expressions, and default directions. Because it has no React dependencies, both the backend and frontend can import it.

### How Views Use the Layer

| View | Search Source | Sort State | Control Used |
|---|---|---|---|
| Batch Scanner | Queue tabs and queue-level text query | Local `queueSort` | `ListToolbar`, `SortSelect` |
| Binder Registry | Parent-controlled search prop | Parent-controlled `sortBy`/`sortDir` | `ListToolbar`, `SortSelect`, `SortableTh` |
| QR Labels | Local queries per tab | No table sort; range validation instead | `ListToolbar` |
| Circulation | Local loan and log queries | Local `loanSort` and `logSort` | `ListToolbar`, `SortSelect`, `SortableTh` |
| Reports | Local movement query | Local sort states per section | `ListToolbar`, `SortSelect` |
| Engine | Local schema filter | Local `schemaSort` | `SortSelect` |

```mermaid
flowchart TD
View["View state"] --> Toolbar["ListToolbar"]
View --> SortSelect["SortSelect"]
View --> SortableTh["SortableTh"]
Toolbar --> Matches["matchesSearch"]
SortSelect --> Flip["flipSort"]
SortableTh --> Flip
Matches --> Rows["Filtered rows"]
Flip --> Accessors["SortAccessors"]
Accessors --> Sorted["sortRows"]
Sorted --> Render["Rendered list"]
```

**Diagram sources**
- [ListControls.tsx:17-68](file://src/components/ListControls.tsx#L17-L68)
- [ListControls.tsx:79-109](file://src/components/ListControls.tsx#L79-L109)
- [ListControls.tsx:125-161](file://src/components/ListControls.tsx#L125-L161)
- [listQuery.ts:17-24](file://src/lib/listQuery.ts#L17-L24)
- [listQuery.ts:48-72](file://src/lib/listQuery.ts#L48-L72)
- [listQuery.ts:78-83](file://src/lib/listQuery.ts#L78-L83)

**Section sources**
- [ListControls.tsx:1-200](file://src/components/ListControls.tsx#L1-L200)
- [listQuery.ts:1-84](file://src/lib/listQuery.ts#L1-L84)
- [listSort.ts:1-51](file://src/lib/listSort.ts#L1-L51)

## Detailed Component Analysis

### Batch Scanner View

#### Purpose

The Batch Scanner View supports high-throughput intake of binder covers. It supports standard file upload and hands-free camera capture, QR sticker detection, OCR staging, duplicate warnings, and batch commit.

#### Props Interface

| Prop | Type | Meaning |
|---|---|---|
| `locations` | `LocationItem[]` | Available shelves used as default location and shelf-switch targets |
| `categories` | `CategoryItem[]` | Categories available during review and commit |
| `onBatchCommitted` | `(created: Binder[], openLabels: boolean) => void` | Parent callback after successful batch commit |

#### State Model

Key local state includes:

- Intake mode: standard or hands-free.
- Queue filter tab: all, exceptions, ready.
- Queue-level search query and sort state.
- OCR concurrency and engine configuration.
- Warmup state for preloading recognition models.
- Staged queue of `BatchStagedItem` objects.
- Default location, operator name, committing flags, success/error states.
- Duplicate checking state.
- Camera lifecycle, audio toggle, settle timing, QR follow-up requirement.
- Auto-shutter phase tracking.
- Session scan counter and temporary notices.

The component also uses refs for synchronous access to mutable values such as the current queue, active workers, scanning IDs, pending QR temp ID, and camera stream.

#### User Interactions

- Start or stop the camera.
- Upload files or capture frames.
- Scan binder QR stickers.
- Switch active shelf by scanning a shelf QR card.
- Mark exceptions, edit metadata, acknowledge duplicate warnings.
- Preload the engine before scanning.
- Commit staged items to the backend.
- Open label printing after commit.

#### Filtering and Sorting

Queue filtering combines tab-based status filtering with a text search. Sorting uses `QUEUE_SORT_OPTIONS`, `QUEUE_SORT_ACCESSORS`, and `QUEUE_SORT_DEFAULTS` together with `flipSort` and `sortRows`. The comment in the source makes this explicit: queue filtering and sorting are render-only, while commit, duplicate checks, and persistence always read the full queue.

#### Bulk Operations

Bulk behavior is centered on the staged queue:

- Multiple captured covers are added to the queue.
- Duplicates within the queue are detected and warned.
- A single commit call sends all staged items to the backend.

#### Real-Time Updates

Real-time behavior includes:

- Local queue persistence across page reloads.
- Live QR decoding from video frames.
- Immediate visual feedback for shelf switches, duplicate warnings, and audio cues.
- Warmup progress shown before the first scan.

#### Backend Integration

| Operation | API Method | Notes |
|---|---|---|
| Load engine configuration | `getEngineConfig` | Sets default OCR concurrency |
| Preload models | `warmEngine` | Shows loading time and readiness |
| Extract OCR text | `extractCoverOcr` | Used during staged processing |
| Check duplicates | `checkBatchDuplicates` | Returns matches grouped by staged item |
| Commit batch | `commitBatch` | Sends staged items and operator name |

```mermaid
flowchart TD
Start(["Capture or Upload"]) --> Decode["Decode QR if present"]
Decode --> IsShelf{"Shelf QR?"}
IsShelf --> |Yes| Switch["Switch active shelf"]
IsShelf --> |No| IsBinder{"Binder QR?"}
IsBinder --> |Yes| StageWithCode["Stage with binder code and token"]
IsBinder --> |No| StageException["Stage as exception"]
StageWithCode --> Queue["Add to staged queue"]
StageException --> Queue
Switch --> Queue
Queue --> Ocr["Run OCR and build staged item"]
Ocr --> Commit["Commit batch to backend"]
Commit --> Success["Show created binders"]
```

**Diagram sources**
- [BatchScannerView.tsx:559-661](file://src/components/BatchScannerView.tsx#L559-L661)
- [BatchScannerView.tsx:671-728](file://src/components/BatchScannerView.tsx#L671-L728)
- [api.ts:185-190](file://src/lib/api.ts#L185-L190)
- [api.ts:207-221](file://src/lib/api.ts#L207-L221)
- [api.ts:223-248](file://src/lib/api.ts#L223-L248)

**Section sources**
- [BatchScannerView.tsx:48-52](file://src/components/BatchScannerView.tsx#L48-L52)
- [BatchScannerView.tsx:74-98](file://src/components/BatchScannerView.tsx#L74-L98)
- [BatchScannerView.tsx:194-245](file://src/components/BatchScannerView.tsx#L194-L245)
- [BatchScannerView.tsx:358-424](file://src/components/BatchScannerView.tsx#L358-L424)
- [BatchScannerView.tsx:559-661](file://src/components/BatchScannerView.tsx#L559-L661)
- [BatchScannerView.tsx:671-728](file://src/components/BatchScannerView.tsx#L671-L728)
- [api.ts:97-103](file://src/lib/api.ts#L97-L103)
- [api.ts:185-190](file://src/lib/api.ts#L185-L190)
- [api.ts:207-248](file://src/lib/api.ts#L207-L248)
- [types.ts:184-220](file://src/types.ts#L184-L220)

### Binder Registry View

#### Purpose

The Binder Registry View presents cataloged binders in table or grid mode. It supports search, status/category/cabinet filtering, sorting, selection, CSV export, bulk relocation, and navigation to batch scanning or label printing.

#### Props Interface

| Prop | Type | Meaning |
|---|---|---|
| `binders` | `Binder[]` | Current filtered/sorted binder list |
| `totalCount` | `number \| undefined` | Optional total count reported by the server |
| `loading` | `boolean` | Loading indicator for registry rows |
| `locations` | `LocationItem[]` | Locations used for cabinet filter and bulk relocate |
| `categories` | `CategoryItem[]` | Categories used for category filter |
| `search` | `string` | Search input value |
| `onSearchChange` | `(val: string) => void` | Search handler |
| `statusFilter` | `string` | Status filter value |
| `onStatusFilterChange` | `(val: string) => void` | Status filter handler |
| `categoryFilter` | `number \| ''` | Category filter value |
| `onCategoryFilterChange` | `(val: number \| '') => void` | Category filter handler |
| `cabinetFilter` | `string` | Cabinet filter value |
| `onCabinetFilterChange` | `(val: string) => void` | Cabinet filter handler |
| `sortBy` | `string` | Current sort column |
| `sortDir` | `'asc' \| 'desc'` | Current sort direction |
| `onSortChange` | `(col: string) => void` | Sort column handler |
| `onSelectBinder` | `(binder: Binder) => void` | Row click handler |
| `onStartBatchScan` | `() => void` | Navigate to batch scanner |
| `onPrintSelectedLabels` | `(selectedBinders: Binder[]) => void` | Open label printing |
| `onRefresh` | `() => void` | Refresh registry data |

#### State Model

Local state includes:

- View mode: table or grid.
- Filter panel visibility.
- Selected binder IDs.
- Bulk relocate dialog state, target location, busy flag, and error message.

Derived state computes:

- Unique cabinets from locations.
- Whether all binders are selected.
- Selected binders array.
- Active filter count.

#### User Interactions

- Search by binder name, code, or shelf.
- Toggle filter panel.
- Filter by status, category, and cabinet.
- Sort by title or updated time.
- Switch between table and grid views.
- Select one or all binders.
- Export CSV.
- Start batch scanning.
- Print QR labels for selected binders.
- Relocate selected binders to a target shelf.

#### Filtering and Sorting

Filtering is controlled by three dropdowns:

- Status: all, available, borrowed, relocated, missing.
- Category: all or a specific category.
- Cabinet: all or a derived cabinet name.

Sorting uses `BINDER_SORT_LIST` from `listSort` and is rendered through `SortSelect` and `SortableTh`. The parent component applies these filters to the binder list; this view exposes the handlers and UI.

#### Bulk Operations

Bulk actions include:

- Select all or individual binders.
- Export only selected binders or all binders.
- Print labels for selected binders.
- Relocate selected binders to a chosen location.

Relocation calls the bulk relocate API and refreshes the registry on success.

#### Real-Time Updates

This view does not poll the server. Real-time updates come from explicit refresh calls triggered by batch commits, bulk operations, or parent navigation.

#### Backend Integration

| Operation | API Method | Notes |
|---|------|---|
| Query binders | `getBinders` | Accepts search, status, category, location, cabinet, sort fields |
| Bulk relocate | `bulkRelocate` | Moves selected binders to a target location |
| CSV export | Utility function | Uses selected or full binder list |

```mermaid
flowchart TD
Input["User applies search, filters, sort"] --> Handler["Parent receives prop callbacks"]
Handler --> Query["Call getBinders with query params"]
Query --> Result["Render table or grid"]
Result --> Selection["User selects binders"]
Selection --> Action{"Action"}
Action --> |Export| Csv["Download CSV"]
Action --> |Relocate| Bulk["Call bulkRelocate"]
Action --> |Print| Labels["Open QrLabelsView"]
Bulk --> Refresh["Refresh registry"]
```

**Diagram sources**
- [BinderRegistryView.tsx:71-99](file://src/components/BinderRegistryView.tsx#L71-L99)
- [BinderRegistryView.tsx:104-155](file://src/components/BinderRegistryView.tsx#L104-L155)
- [BinderRegistryView.tsx:157-249](file://src/components/BinderRegistryView.tsx#L157-L249)
- [BinderRegistryView.tsx:251-315](file://src/components/BinderRegistryView.tsx#L251-L315)
- [BinderRegistryView.tsx:317-380](file://src/components/BinderRegistryView.tsx#L317-L380)
- [api.ts:161-173](file://src/lib/api.ts#L161-L173)
- [api.ts:291-296](file://src/lib/api.ts#L291-L296)

**Section sources**
- [BinderRegistryView.tsx:21-42](file://src/components/BinderRegistryView.tsx#L21-L42)
- [BinderRegistryView.tsx:63-99](file://src/components/BinderRegistryView.tsx#L63-L99)
- [BinderRegistryView.tsx:104-155](file://src/components/BinderRegistryView.tsx#L104-L155)
- [BinderRegistryView.tsx:157-249](file://src/components/BinderRegistryView.tsx#L157-L249)
- [BinderRegistryView.tsx:251-315](file://src/components/BinderRegistryView.tsx#L251-L315)
- [BinderRegistryView.tsx:317-380](file://src/components/BinderRegistryView.tsx#L317-L380)
- [api.ts:161-173](file://src/lib/api.ts#L161-L173)
- [api.ts:291-296](file://src/lib/api.ts#L291-L296)
- [types.ts:34-66](file://src/types.ts#L34-L66)

### QR Labels View

#### Purpose

The QR Labels View generates printable QR sheets for three purposes:

1. Indexed binder labels.
2. Pre-printed sequential blank stickers.
3. Shelf-switch cards.

#### Props Interface

| Prop | Type | Meaning |
|---|---|---|
| `binders` | `Binder[]` | Cataloged binders available for label printing |
| `locations` | `LocationItem[]` | Shelf locations available for shelf-card printing |
| `initialSelectedIds` | `number[]` | Optional initial selection for indexed labels |

#### State Model

Key state includes:

- Active tab: indexed, preprint, or shelf-cards.
- Selected binder IDs for indexed labels.
- Reservation count, reservation busy/flash/error/notice state.
- Reserved sticker pool, active batch stickers, available count.
- Pool pulse sequence and delta for highlighting new stickers.
- Range start/end inputs for printing unused stickers.
- Selected location IDs for shelf cards.
- Local search queries for binders, locations, and reserved stickers.

#### User Interactions

- Select all or clear indexed binders.
- Print indexed labels.
- Choose reservation batch size.
- Reserve sequential blank stickers.
- Load all unused reserved stickers.
- Print a numeric range of unused stickers.
- Select all or clear shelf locations.
- Print shelf-switch cards.

#### Filtering and Sorting

There is no server-side filtering. Indexed labels use client-side selection. Shelf cards use client-side checkbox selection. Blank sticker range printing validates numeric bounds against the reserved pool. All chooser grids use `ListToolbar` and `matchesSearch` for consistent filtering.

#### Bulk Operations

Bulk behavior includes:

- Reserving multiple sequential stickers at once.
- Printing a range of unused stickers.
- Selecting all binders or locations.

#### Real-Time Updates

Reservation results update the pool, highlight newly reserved stickers, and auto-dismiss notices. The print action queues `window.print()` after a short delay so the DOM repaints before printing.

#### Backend Integration

| Operation | API Method | Notes |
|---|---|---|
| Load reserved stickers | `getReservedStickers` | Returns available count and reserved sticker list |
| Reserve stickers | `reserveStickers` | Creates sequential blank sticker records |

```mermaid
flowchart TD
Tab["Active Tab"] --> Indexed{"Indexed?"}
Indexed --> |Yes| SelectBinders["Select binders"]
SelectBinders --> PrintIndexed["Print indexed labels"]
Indexed --> |No| Preprint{"Preprint?"}
Preprint --> |Yes| Reserve["Reserve sequential stickers"]
Reserve --> Pool["Load reserved pool"]
Pool --> Range["Validate and print range"]
Preprint --> |No| ShelfCards{"Shelf Cards?"}
ShelfCards --> SelectLocations["Select locations"]
SelectLocations --> PrintShelf["Print shelf cards"]
```

**Diagram sources**
- [QrLabelsView.tsx:25-50](file://src/components/QrLabelsView.tsx#L25-L50)
- [QrLabelsView.tsx:99-120](file://src/components/QrLabelsView.tsx#L99-L120)
- [QrLabelsView.tsx:150-186](file://src/components/QrLabelsView.tsx#L150-L186)
- [QrLabelsView.tsx:188-227](file://src/components/QrLabelsView.tsx#L188-L227)
- [QrLabelsView.tsx:229-279](file://src/components/QrLabelsView.tsx#L229-L279)
- [QrLabelsView.tsx:281-336](file://src/components/QrLabelsView.tsx#L281-L336)
- [QrLabelsView.tsx:338-535](file://src/components/QrLabelsView.tsx#L338-L535)
- [QrLabelsView.tsx:537-588](file://src/components/QrLabelsView.tsx#L537-L588)
- [api.ts:192-205](file://src/lib/api.ts#L192-L205)

**Section sources**
- [QrLabelsView.tsx:19-23](file://src/components/QrLabelsView.tsx#L19-L23)
- [QrLabelsView.tsx:25-50](file://src/components/QrLabelsView.tsx#L25-L50)
- [QrLabelsView.tsx:99-120](file://src/components/QrLabelsView.tsx#L99-L120)
- [QrLabelsView.tsx:150-186](file://src/components/QrLabelsView.tsx#L150-L186)
- [QrLabelsView.tsx:188-227](file://src/components/QrLabelsView.tsx#L188-L227)
- [QrLabelsView.tsx:229-279](file://src/components/QrLabelsView.tsx#L229-L279)
- [QrLabelsView.tsx:281-336](file://src/components/QrLabelsView.tsx#L281-L336)
- [QrLabelsView.tsx:338-535](file://src/components/QrLabelsView.tsx#L338-L535)
- [QrLabelsView.tsx:537-588](file://src/components/QrLabelsView.tsx#L537-L588)
- [api.ts:192-205](file://src/lib/api.ts#L192-L205)
- [types.ts:164-171](file://src/types.ts#L164-L171)

### Circulation View

#### Purpose

The Circulation View shows currently checked-out binders, highlights overdue binders, allows quick returns, and displays the complete movement ledger.

#### Props Interface

| Prop | Type | Meaning |
|---|---|---|
| `mode` | `'circulation' \| 'overdue'` | Controls which loan list is shown |
| `binders` | `Binder[]` | Binder list used to compute borrowed and overdue sets |
| `onSelectBinder` | `(binder: Binder) => void` | Click-to-inspect handler |
| `onRefresh` | `() => void` | Refresh after quick return |

#### State Model

Local state includes:

- Circulation log entries.
- Log loading flag.
- Action filter for the movement ledger.
- Local log search, log sort state, loan search, and loan sort state.
- Returning binder ID for per-row busy state.

Derived state computes:

- Borrowed binders.
- Overdue binders using the overdue helper.
- Active loan list based on mode.

#### User Interactions

- Switch between circulation and overdue modes.
- Filter movement logs by action.
- Search loans and logs.
- Sort loans and logs.
- Click a binder row to inspect it.
- Return a borrowed binder to its home shelf.

#### Filtering and Sorting

The movement ledger supports filtering by action and text search. Both tables use `ListToolbar` and `SortSelect`. Loans are searched with `matchesSearch` and sorted with `sortRows` and `LOAN_ACCESSORS`. Logs are loaded with server-side search, sort, and action filtering.

#### Bulk Operations

There is no bulk operation in this view. Quick return is performed one binder at a time.

#### Real-Time Updates

Logs are loaded when the mode or action filter changes. After a quick return, the parent refresh callback updates the binder list and logs.

#### Backend Integration

| Operation | API Method | Notes |
|---|---|---|
| Load circulation logs | `getCirculationLogs` | Optional action filter plus search and sort |
| Return binder | `circulateBinder` | Posts returned action with home location and notes |

```mermaid
sequenceDiagram
participant User as "Operator"
participant View as "CirculationView"
participant Api as "API Client"
participant Server as "Backend API"
User->>View : Open circulation or overdue tab
View->>Api : getCirculationLogs(actionFilter, search, sortBy, sortDir)
Api->>Server : GET /api/circulation
Server-->>Api : Movement logs
Api-->>View : Logs
View->>View : Render borrowed/overdue table
User->>View : Click Return to Shelf
View->>Api : circulateBinder(id, returned payload)
Api->>Server : POST /api/binders/{id}/circulate
Server-->>Api : Updated binder
Api-->>View : Updated binder
View->>View : Call onRefresh()
```

**Diagram sources**
- [CirculationView.tsx:21-34](file://src/components/CirculationView.tsx#L21-L34)
- [CirculationView.tsx:36-50](file://src/components/CirculationView.tsx#L36-L50)
- [CirculationView.tsx:52-64](file://src/components/CirculationView.tsx#L52-L64)
- [CirculationView.tsx:149-166](file://src/components/CirculationView.tsx#L149-L166)
- [api.ts:274-289](file://src/lib/api.ts#L274-L289)
- [api.ts:349-352](file://src/lib/api.ts#L349-L352)

**Section sources**
- [CirculationView.tsx:17-22](file://src/components/CirculationView.tsx#L17-L22)
- [CirculationView.tsx:24-54](file://src/components/CirculationView.tsx#L24-L54)
- [CirculationView.tsx:56-70](file://src/components/CirculationView.tsx#L56-L70)
- [CirculationView.tsx:82-115](file://src/components/CirculationView.tsx#L82-L115)
- [CirculationView.tsx:117-143](file://src/components/CirculationView.tsx#L117-L143)
- [CirculationView.tsx:145-185](file://src/components/CirculationView.tsx#L145-L185)
- [CirculationView.tsx:279-325](file://src/components/CirculationView.tsx#L279-L325)
- [api.ts:274-289](file://src/lib/api.ts#L274-L289)
- [api.ts:349-352](file://src/lib/api.ts#L349-L352)
- [types.ts:89-104](file://src/types.ts#L89-L104)

### Reports View

#### Purpose

The Reports View provides a dashboard-style summary of inventory health, category distribution, cabinet storage capacity, and recent desk circulation activity.

#### Props Interface

This view has no props. It loads report data directly from the backend.

#### State Model

Local state includes:

- Report summary object.
- Loading flag.
- Category sort state.
- Cabinet sort state.
- Movement search query.
- Movement sort state.

#### User Interactions

The view is read-only except for searching and sorting the recent movement list. Users navigate to it to review inventory and circulation summaries.

#### Filtering and Sorting

Category and cabinet sections use `SortSelect` and `sortRows` with dedicated accessors. Recent movements use `ListToolbar` and `matchesSearch` for search and `sortRows` for sorting.

#### Bulk Operations

None.

#### Real-Time Updates

The view fetches data once on mount. Real-time updates must be initiated by navigating away and back or by refreshing the parent route.

#### Backend Integration

| Operation | API Method | Notes |
|---|---|---|
| Load reports | `getReports` | Returns totals, category breakdown, cabinet breakdown, and recent movements |

```mermaid
flowchart TD
Mount["Component mounts"] --> Fetch["Call getReports"]
Fetch --> Loading["Show loading state"]
Fetch --> Data["Set ReportsSummary"]
Data --> Totals["Render KPI strip"]
Data --> Categories["Render category bars"]
Data --> Cabinets["Render cabinet capacity bars"]
Data --> Recent["Render recent movements"]
```

**Diagram sources**
- [ReportsView.tsx:7-16](file://src/components/ReportsView.tsx#L7-L16)
- [ReportsView.tsx:18-26](file://src/components/ReportsView.tsx#L18-L26)
- [ReportsView.tsx:28-155](file://src/components/ReportsView.tsx#L28-L155)
- [api.ts:390-392](file://src/lib/api.ts#L390-L392)
- [types.ts:255-280](file://src/types.ts#L255-L280)

**Section sources**
- [ReportsView.tsx:7-16](file://src/components/ReportsView.tsx#L7-L16)
- [ReportsView.tsx:18-26](file://src/components/ReportsView.tsx#L18-L26)
- [ReportsView.tsx:28-155](file://src/components/ReportsView.tsx#L28-L155)
- [ReportsView.tsx:49-106](file://src/components/ReportsView.tsx#L49-L106)
- [ReportsView.tsx:108-116](file://src/components/ReportsView.tsx#L108-L116)
- [api.ts:390-392](file://src/lib/api.ts#L390-L392)
- [types.ts:255-280](file://src/types.ts#L255-L280)

### Engine View

#### Purpose

The Engine View manages OCR document schemas, training tokens, corpus statistics, lexicon rebuilding, and classifier refinement. It is the control surface for the learning loop behind OCR classification.

#### Props Interface

This view has no props. It manages schema editing, training, and engine status internally.

#### State Model

Key state includes:

- Loaded schemas and selected document type.
- Draft schema and field IDs.
- Baseline snapshot for dirty detection.
- Collapsed field sections and focus ID.
- Creating vs editing mode.
- Training token input and visibility.
- Filter for schema list.
- Schema sort state.
- Loading, saving, training, and rebuilding flags.
- Training result, corpus summary, engine config, lexicon result.
- Errors and notices.

#### User Interactions

- Load schemas.
- Create a new schema or edit an existing one.
- Add, remove, move, and duplicate metadata fields.
- Validate field keys and options.
- Save schema with a training token.
- Rebuild the lexicon.
- Refine the classifier.
- View engine configuration and corpus statistics.

#### Filtering and Sorting

Schema list filtering searches display name, document type, description, and detection keywords. Field validation issues are computed locally. Sorting uses `SCHEMA_SORT_OPTIONS`, `SCHEMA_ACCESSORS`, `SCHEMA_SORT_DEFAULTS`, `flipSort`, and `sortRows`.

#### Bulk Operations

There is no bulk operation. Saving, training, and lexicon rebuilding are single-action operations protected by token validation and busy flags.

#### Real-Time Updates

- Dirty detection warns before leaving with unsaved changes.
- Notices auto-dismiss after a timeout.
- Corpus and engine config are loaded in parallel.
- Training and lexicon results update the UI immediately.

#### Backend Integration

| Operation | API Method | Notes |
|---|---|---|
| Load schemas | `getOcrDocumentSchemas` | Returns schema list |
| Save schema | `saveOcrDocumentSchema` | POST for create, PUT for update |
| Train classifier | `trainOcrClassifier` | Requires training token |
| Rebuild lexicon | `rebuildLexicon` | Requires training token |
| Load engine config | `getEngineConfig` | Displays engine, device, workers, models |
| Load corpus | `getEngineCorpus` | Displays documents, classes, corrections |

```mermaid
classDiagram
class EngineView {
+schemas
+selectedType
+draft
+fieldIds
+baseline
+collapsed
+focusId
+creating
+token
+filter
+schemaSort
+loading
+saving
+training
+trainingResult
+engineConfig
+corpus
+rebuilding
+lexiconResult
+error
+notice
+loadSchemas()
+saveSchema()
+trainClassifier()
+rebuildLexicon()
}
class OcrDocumentSchema {
+documentType
+schemaVersion
+displayName
+description
+detectionKeywords
+fields
+builtIn
}
class OcrMetadataField {
+key
+label
+type
+required
+helpText
+options
}
EngineView --> OcrDocumentSchema : "edits"
OcrDocumentSchema --> OcrMetadataField : "contains"
```

**Diagram sources**
- [EngineView.tsx:355-384](file://src/components/EngineView.tsx#L355-L384)
- [EngineView.tsx:399-421](file://src/components/EngineView.tsx#L399-L421)
- [EngineView.tsx:497-528](file://src/components/EngineView.tsx#L497-L528)
- [EngineView.tsx:530-570](file://src/components/EngineView.tsx#L530-L570)
- [EngineView.tsx:700-717](file://src/components/EngineView.tsx#L700-L717)
- [types.ts:68-87](file://src/types.ts#L68-L87)
- [api.ts:133-159](file://src/lib/api.ts#L133-L159)

**Section sources**
- [EngineView.tsx:355-384](file://src/components/EngineView.tsx#L355-L384)
- [EngineView.tsx:399-421](file://src/components/EngineView.tsx#L399-L421)
- [EngineView.tsx:497-528](file://src/components/EngineView.tsx#L497-L528)
- [EngineView.tsx:530-570](file://src/components/EngineView.tsx#L530-L570)
- [EngineView.tsx:700-717](file://src/components/EngineView.tsx#L700-L717)
- [api.ts:133-159](file://src/lib/api.ts#L133-L159)
- [types.ts:68-87](file://src/types.ts#L68-L87)

## Dependency Analysis

The views depend on shared types, the API client, shared list controls, and filtering/sorting utilities. The API client depends on `fetch` and returns typed promises.

```mermaid
graph LR
Batch["BatchScannerView"] --> Types["types.ts"]
Registry["BinderRegistryView"] --> Types
Labels["QrLabelsView"] --> Types
Circulation["CirculationView"] --> Types
Reports["ReportsView"] --> Types
Engine["EngineView"] --> Types
Batch --> ListControls["ListControls.tsx"]
Registry --> ListControls
Labels --> ListControls
Circulation --> ListControls
Reports --> ListControls
Engine --> ListControls
ListControls --> ListQuery["listQuery.ts"]
ListControls --> ListSort["listSort.ts"]
Batch --> Api["api.ts"]
Registry --> Api
Labels --> Api
Circulation --> Api
Reports --> Api
Engine --> Api
```

**Diagram sources**
- [BatchScannerView.tsx:22-46](file://src/components/BatchScannerView.tsx#L22-L46)
- [BinderRegistryView.tsx:13-18](file://src/components/BinderRegistryView.tsx#L13-L18)
- [QrLabelsView.tsx:13-17](file://src/components/QrLabelsView.tsx#L13-L17)
- [CirculationView.tsx:3-15](file://src/components/CirculationView.tsx#L3-L15)
- [ReportsView.tsx:3-7](file://src/components/ReportsView.tsx#L3-L7)
- [EngineView.tsx:26-45](file://src/components/EngineView.tsx#L26-L45)
- [ListControls.tsx:1-4](file://src/components/ListControls.tsx#L1-L4)
- [listQuery.ts:1-4](file://src/lib/listQuery.ts#L1-L4)
- [listSort.ts:1-3](file://src/lib/listSort.ts#L1-L3)
- [api.ts:1-16](file://src/lib/api.ts#L1-L16)
- [types.ts:1-32](file://src/types.ts#L1-L32)

**Section sources**
- [api.ts:17-30](file://src/lib/api.ts#L17-L30)
- [api.ts:96-393](file://src/lib/api.ts#L96-L393)
- [types.ts:1-281](file://src/types.ts#L1-L281)
- [ListControls.tsx:1-200](file://src/components/ListControls.tsx#L1-L200)
- [listQuery.ts:1-84](file://src/lib/listQuery.ts#L1-L84)
- [listSort.ts:1-51](file://src/lib/listSort.ts#L1-L51)

## Performance Considerations

- **Batch Scanner**: Avoid repeated re-decoding of QR codes by caching known payloads. Use robust decoding at reduced canvas sizes for large flatbed scans. Keep OCR concurrency aligned with engine configuration. Persist the staged queue to browser storage so long shifts survive reloads.
- **Binder Registry**: Prefer server-side filtering and sorting where possible. The view already exposes search, status, category, cabinet, sort column, and sort direction. Large registries should avoid rendering thousands of rows without virtualization.
- **QR Labels**: Reserve stickers in batches appropriate for shift volume. Range printing validates bounds client-side to avoid unnecessary network calls.
- **Circulation**: Load logs only when needed. The view already loads logs when the mode or action filter changes.
- **Reports**: The view loads a single summary object. If the dataset grows, consider adding cache-busting or refresh controls in the parent route.
- **Engine**: Training and lexicon rebuilding are long-running operations. Busy flags prevent double submissions. Token validation prevents accidental saves or training runs.
- **Shared list layer**: `matchesSearch` and `sortRows` return new arrays and preserve original row order for equal values. This avoids accidental mutation and keeps server order predictable when a sort key is unknown.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide

| Symptom | Likely Cause | Recommended Fix |
|---|---|---|
| Camera fails to start | Permission denied or device unavailable | Check browser permissions and hardware availability |
| QR not detected | Poor lighting, blur, or non-Folio QR | Improve framing, retry, or mark as exception |
| Staged queue lost | Storage unavailable or private browsing | Resolve storage issue or keep the page open |
| Batch commit fails | Network error or invalid staged data | Inspect console error and verify required fields |
| Duplicate warning appears | Same binder code or QR token in queue | Acknowledge or remove the duplicate |
| CSV export empty | No binders loaded | Refresh registry and apply filters |
| Bulk relocate fails | Invalid target location or permission error | Choose a valid location and retry |
| Quick return does nothing | Already returning or API error | Wait for busy state or check network |
| Reports not loading | Reports endpoint unavailable | Refresh or check backend health |
| Schema save blocked | Missing token or invalid field key | Enter training token and fix field validation |
| Classifier training fails | Invalid token or engine unavailable | Verify token and engine status |
| Sort dropdown does nothing | Unknown sort key passed to `sortRows` | Ensure the key exists in the view’s accessors |
| Search shows wrong count | `shown` and `total` do not match computed rows | Pass filtered length as `shown` and base list length as `total` |

**Section sources**
- [BatchScannerView.tsx:241-258](file://src/components/BatchScannerView.tsx#L241-L258)
- [BatchScannerView.tsx:431-473](file://src/components/BatchScannerView.tsx#L431-L473)
- [BatchScannerView.tsx:559-661](file://src/components/BatchScannerView.tsx#L559-L661)
- [BinderRegistryView.tsx:141-155](file://src/components/BinderRegistryView.tsx#L141-L155)
- [CirculationView.tsx:52-64](file://src/components/CirculationView.tsx#L52-L64)
- [EngineView.tsx:497-528](file://src/components/EngineView.tsx#L497-L528)
- [EngineView.tsx:530-570](file://src/components/EngineView.tsx#L530-L570)
- [ListControls.tsx:17-68](file://src/components/ListControls.tsx#L17-L68)
- [listQuery.ts:48-72](file://src/lib/listQuery.ts#L48-L72)
- [api.ts:17-30](file://src/lib/api.ts#L17-L30)

## Conclusion

The main application views provide a cohesive workflow from physical intake to catalog management, labeling, circulation tracking, reporting, and OCR engine tuning. Batch Scanner handles capture, QR logic, and staged processing. Binder Registry centralizes discovery, filtering, sorting, and bulk operations. QR Labels supports indexed labels, sequential sticker reservations, and shelf cards. Circulation tracks loans and movement history. Reports summarizes inventory health. Engine View closes the learning loop by managing schemas, corpus statistics, lexicon rebuilding, and classifier refinement.

All main views now share a consistent filtering and sorting pattern. `ListControls` provides uniform search, sort, and table-header controls, while `listQuery` supplies matching, sorting, and direction-flip logic. Server-facing sort metadata lives in `listSort` so the UI and backend remain synchronized. For best results, pair server-side filtering and pagination with the exposed prop interfaces, keep training tokens secure, and rely on the API client’s error handling for consistent user feedback.

[No sources needed since this section summarizes without analyzing specific files]