# Main Application Views

<cite>
**Referenced Files in This Document**
- [BatchScannerView.tsx](file://src/components/BatchScannerView.tsx)
- [BinderRegistryView.tsx](file://src/components/BinderRegistryView.tsx)
- [QrLabelsView.tsx](file://src/components/QrLabelsView.tsx)
- [CirculationView.tsx](file://src/components/CirculationView.tsx)
- [ReportsView.tsx](file://src/components/ReportsView.tsx)
- [EngineView.tsx](file://src/components/EngineView.tsx)
- [api.ts](file://src/lib/api.ts)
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

The main application views form the operator-facing layer of a physical document classification and circulation system. Each view owns a specific workflow:

- **Batch Scanner View** captures binder cover images, detects QR stickers, runs OCR, stages items locally, checks for duplicates, and commits binders to the backend.
- **Binder Registry View** lists, filters, sorts, selects, exports, relocates, and previews printed labels for cataloged binders.
- **QR Labels View** prints indexed binder labels, reserves sequential blank sticker codes, and prints shelf-switch cards.
- **Circulation View** tracks borrowed and overdue binders and shows the full movement ledger.
- **Reports View** displays inventory totals, category distribution, cabinet capacity, and recent desk activity.
- **Engine View** manages OCR document schemas, training tokens, corpus statistics, lexicon rebuilding, and classifier refinement.

All views share a common API client and TypeScript type layer. The documentation below explains each view’s props, state model, user interactions, filtering and sorting behavior, bulk operations, real-time updates, and backend integration.

## Project Structure

The relevant frontend code is organized by feature component under `src/components`, with shared data contracts in `src/types.ts` and HTTP helpers in `src/lib/api.ts`.

```mermaid
graph TB
Batch["BatchScannerView"] --> Api["API Client"]
Registry["BinderRegistryView"] --> Api
Labels["QrLabelsView"] --> Api
Circulation["CirculationView"] --> Api
Reports["ReportsView"] --> Api
Engine["EngineView"] --> Api
Api --> Types["Shared TypeScript Types"]
```

**Diagram sources**
- [BatchScannerView.tsx:1-40](file://src/components/BatchScannerView.tsx#L1-L40)
- [BinderRegistryView.tsx:1-40](file://src/components/BinderRegistryView.tsx#L1-L40)
- [QrLabelsView.tsx:1-25](file://src/components/QrLabelsView.tsx#L1-L25)
- [CirculationView.tsx:1-15](file://src/components/CirculationView.tsx#L1-L15)
- [ReportsView.tsx:1-10](file://src/components/ReportsView.tsx#L1-L10)
- [EngineView.tsx:1-35](file://src/components/EngineView.tsx#L1-L35)
- [api.ts:1-16](file://src/lib/api.ts#L1-L16)
- [types.ts:1-32](file://src/types.ts#L1-L32)

**Section sources**
- [BatchScannerView.tsx:1-40](file://src/components/BatchScannerView.tsx#L1-L40)
- [BinderRegistryView.tsx:1-40](file://src/components/BinderRegistryView.tsx#L1-L40)
- [QrLabelsView.tsx:1-25](file://src/components/QrLabelsView.tsx#L1-L25)
- [CirculationView.tsx:1-15](file://src/components/CirculationView.tsx#L1-L15)
- [ReportsView.tsx:1-10](file://src/components/ReportsView.tsx#L1-L10)
- [EngineView.tsx:1-35](file://src/components/EngineView.tsx#L1-L35)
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
- [BatchScannerView.tsx:38-42](file://src/components/BatchScannerView.tsx#L38-L42)
- [BinderRegistryView.tsx:20-40](file://src/components/BinderRegistryView.tsx#L20-L40)
- [QrLabelsView.tsx:17-21](file://src/components/QrLabelsView.tsx#L17-L21)
- [CirculationView.tsx:8-13](file://src/components/CirculationView.tsx#L8-L13)
- [ReportsView.tsx:7-10](file://src/components/ReportsView.tsx#L7-L10)
- [EngineView.tsx:329-354](file://src/components/EngineView.tsx#L329-L354)
- [api.ts:96-393](file://src/lib/api.ts#L96-L393)

## Architecture Overview

Each view is a React component that reads props from its parent route or layout, maintains local UI state, calls `api.*` methods, and renders user controls. The API client wraps `fetch` and throws typed errors when responses are not successful.

```mermaid
sequenceDiagram
participant User as "Operator"
participant View as "Main View Component"
participant Api as "API Client"
participant Server as "Backend API"
User->>View : Interact with UI
View->>Api : Call method such as getBinders, commitBatch, getCirculationLogs
Api->>Server : HTTP request with JSON body or query parameters
Server-->>Api : JSON response or error status
Api-->>View : Typed result or thrown Error
View->>View : Update local state, show notices, re-render
```

**Diagram sources**
- [api.ts:17-30](file://src/lib/api.ts#L17-L30)
- [api.ts:161-173](file://src/lib/api.ts#L161-L173)
- [api.ts:223-248](file://src/lib/api.ts#L223-L248)
- [api.ts:349-352](file://src/lib/api.ts#L349-L352)
- [api.ts:390-392](file://src/lib/api.ts#L390-L392)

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

Filtering is implemented through queue tabs rather than server-side pagination. The queue can be filtered into all, exceptions, and ready states. Duplicate warnings are attached per item.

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
- [BatchScannerView.tsx:38-42](file://src/components/BatchScannerView.tsx#L38-L42)
- [BatchScannerView.tsx:158-240](file://src/components/BatchScannerView.tsx#L158-L240)
- [BatchScannerView.tsx:273-315](file://src/components/BatchScannerView.tsx#L273-L315)
- [BatchScannerView.tsx:341-377](file://src/components/BatchScannerView.tsx#L341-L377)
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

Sorting toggles between title and updated timestamp with ascending or descending direction. The parent component is responsible for applying these filters to the binder list; this view exposes the handlers and UI.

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
- [BinderRegistryView.tsx:20-40](file://src/components/BinderRegistryView.tsx#L20-L40)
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

There is no server-side filtering. Indexed labels use client-side selection. Shelf cards use client-side checkbox selection. Blank sticker range printing validates numeric bounds against the reserved pool.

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
- [QrLabelsView.tsx:17-21](file://src/components/QrLabelsView.tsx#L17-L21)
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
- Returning binder ID for per-row busy state.

Derived state computes:

- Borrowed binders.
- Overdue binders using the overdue helper.
- Active loan list based on mode.

#### User Interactions

- Switch between circulation and overdue modes.
- Filter movement logs by action.
- Click a binder row to inspect it.
- Return a borrowed binder to its home shelf.

#### Filtering and Sorting

The movement ledger supports filtering by action:

- All actions.
- Indexed.
- Pulled out or borrowed.
- Returned.
- Relocated.
- Audited.
- Flagged missing.

The borrowed/overdue tables are computed from the incoming binder list rather than sorted by the view itself.

#### Bulk Operations

There is no bulk operation in this view. Quick return is performed one binder at a time.

#### Real-Time Updates

Logs are loaded when the mode or action filter changes. After a quick return, the parent refresh callback updates the binder list and logs.

#### Backend Integration

| Operation | API Method | Notes |
|---|---|---|
| Load circulation logs | `getCirculationLogs` | Optional action filter |
| Return binder | `circulateBinder` | Posts returned action with home location and notes |

```mermaid
sequenceDiagram
participant User as "Operator"
participant View as "CirculationView"
participant Api as "API Client"
participant Server as "Backend API"
User->>View : Open circulation or overdue tab
View->>Api : getCirculationLogs(actionFilter)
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
- [CirculationView.tsx:8-13](file://src/components/CirculationView.tsx#L8-L13)
- [CirculationView.tsx:21-34](file://src/components/CirculationView.tsx#L21-L34)
- [CirculationView.tsx:36-50](file://src/components/CirculationView.tsx#L36-L50)
- [CirculationView.tsx:52-64](file://src/components/CirculationView.tsx#L52-L64)
- [CirculationView.tsx:149-166](file://src/components/CirculationView.tsx#L149-L166)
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

#### User Interactions

The view is read-only. Users navigate to it to review inventory and circulation summaries.

#### Filtering and Sorting

There is no filtering or sorting. Data is rendered as provided by the reports endpoint.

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

Schema list filtering searches display name and document type. Field validation issues are computed locally.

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
- [EngineView.tsx:329-354](file://src/components/EngineView.tsx#L329-L354)
- [EngineView.tsx:369-391](file://src/components/EngineView.tsx#L369-L391)
- [EngineView.tsx:467-498](file://src/components/EngineView.tsx#L467-L498)
- [EngineView.tsx:500-540](file://src/components/EngineView.tsx#L500-L540)
- [EngineView.tsx:557-665](file://src/components/EngineView.tsx#L557-L665)
- [types.ts:68-87](file://src/types.ts#L68-L87)
- [api.ts:133-159](file://src/lib/api.ts#L133-L159)

**Section sources**
- [EngineView.tsx:329-354](file://src/components/EngineView.tsx#L329-L354)
- [EngineView.tsx:369-391](file://src/components/EngineView.tsx#L369-L391)
- [EngineView.tsx:467-498](file://src/components/EngineView.tsx#L467-L498)
- [EngineView.tsx:500-540](file://src/components/EngineView.tsx#L500-L540)
- [EngineView.tsx:557-665](file://src/components/EngineView.tsx#L557-L665)
- [api.ts:133-159](file://src/lib/api.ts#L133-L159)
- [types.ts:68-87](file://src/types.ts#L68-L87)

## Dependency Analysis

The views depend on shared types and the API client. The API client depends on `fetch` and returns typed promises.

```mermaid
graph LR
Batch["BatchScannerView"] --> Types["types.ts"]
Registry["BinderRegistryView"] --> Types
Labels["QrLabelsView"] --> Types
Circulation["CirculationView"] --> Types
Reports["ReportsView"] --> Types
Engine["EngineView"] --> Types
Batch --> Api["api.ts"]
Registry --> Api
Labels --> Api
Circulation --> Api
Reports --> Api
Engine --> Api
```

**Diagram sources**
- [BatchScannerView.tsx:21-35](file://src/components/BatchScannerView.tsx#L21-L35)
- [BinderRegistryView.tsx:14-18](file://src/components/BinderRegistryView.tsx#L14-L18)
- [QrLabelsView.tsx:13-15](file://src/components/QrLabelsView.tsx#L13-L15)
- [CirculationView.tsx:3-6](file://src/components/CirculationView.tsx#L3-L6)
- [ReportsView.tsx:3-5](file://src/components/ReportsView.tsx#L3-L5)
- [EngineView.tsx:26-37](file://src/components/EngineView.tsx#L26-L37)
- [api.ts:1-16](file://src/lib/api.ts#L1-L16)
- [types.ts:1-32](file://src/types.ts#L1-L32)

**Section sources**
- [api.ts:17-30](file://src/lib/api.ts#L17-L30)
- [api.ts:96-393](file://src/lib/api.ts#L96-L393)
- [types.ts:1-281](file://src/types.ts#L1-L281)

## Performance Considerations

- **Batch Scanner**: Avoid repeated re-decoding of QR codes by caching known payloads. Use robust decoding at reduced canvas sizes for large flatbed scans. Keep OCR concurrency aligned with engine configuration. Persist the staged queue to browser storage so long shifts survive reloads.
- **Binder Registry**: Prefer server-side filtering and sorting where possible. The view already exposes search, status, category, cabinet, sort column, and sort direction. Large registries should avoid rendering thousands of rows without virtualization.
- **QR Labels**: Reserve stickers in batches appropriate for shift volume. Range printing validates bounds client-side to avoid unnecessary network calls.
- **Circulation**: Load logs only when needed. The view already loads logs when the mode or action filter changes.
- **Reports**: The view loads a single summary object. If the dataset grows, consider adding cache-busting or refresh controls in the parent route.
- **Engine**: Training and lexicon rebuilding are long-running operations. Busy flags prevent double submissions. Token validation prevents accidental saves or training runs.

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

**Section sources**
- [BatchScannerView.tsx:241-258](file://src/components/BatchScannerView.tsx#L241-L258)
- [BatchScannerView.tsx:431-473](file://src/components/BatchScannerView.tsx#L431-L473)
- [BatchScannerView.tsx:559-661](file://src/components/BatchScannerView.tsx#L559-L661)
- [BinderRegistryView.tsx:141-155](file://src/components/BinderRegistryView.tsx#L141-L155)
- [CirculationView.tsx:52-64](file://src/components/CirculationView.tsx#L52-L64)
- [EngineView.tsx:467-498](file://src/components/EngineView.tsx#L467-L498)
- [EngineView.tsx:500-540](file://src/components/EngineView.tsx#L500-L540)
- [api.ts:17-30](file://src/lib/api.ts#L17-L30)

## Conclusion

The main application views provide a cohesive workflow from physical intake to catalog management, labeling, circulation tracking, reporting, and OCR engine tuning. Batch Scanner handles capture, QR logic, and staged processing. Binder Registry centralizes discovery, filtering, sorting, and bulk operations. QR Labels supports indexed labels, sequential sticker reservations, and shelf cards. Circulation tracks loans and movement history. Reports summarizes inventory health. Engine View closes the learning loop by managing schemas, corpus statistics, lexicon rebuilding, and classifier refinement.

For best results, pair server-side filtering and pagination with the exposed prop interfaces, keep training tokens secure, and rely on the API client’s error handling for consistent user feedback.

[No sources needed since this section summarizes without analyzing specific files]