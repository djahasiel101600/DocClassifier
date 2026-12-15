# Binder Registry View

<cite>
**Referenced Files in This Document**
- [BinderRegistryView.tsx](file://src/components/BinderRegistryView.tsx)
- [App.tsx](file://src/App.tsx)
- [api.ts](file://src/lib/api.ts)
- [types.ts](file://src/types.ts)
- [BinderDetailDrawer.tsx](file://src/components/BinderDetailDrawer.tsx)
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
The Binder Registry View is the primary interface for browsing, searching, filtering, and managing physical binders. It provides a responsive data table and grid view, supports search, status/category/cabinet filters, sorting, selection, CSV export, bulk relocation, and integration with binder detail editing, circulation operations, and QR label printing. The component receives filtered data from the application root and delegates state changes to parent handlers that call backend APIs.

## Project Structure
The registry feature spans several files:
- UI list and toolbar: `src/components/BinderRegistryView.tsx`
- Parent orchestration and filter/sort state: `src/App.tsx`
- Data model types: `src/types.ts`
- Backend API client: `src/lib/api.ts`
- Detail drawer for editing, circulation, and deletion: `src/components/BinderDetailDrawer.tsx`
- Server-side circulation and bulk relocate endpoints: `server.ts`

```mermaid
graph TB
App["App.tsx<br/>Parent state & routing"] --> Registry["BinderRegistryView.tsx<br/>List, filters, sort, selection, export"]
Registry --> Drawer["BinderDetailDrawer.tsx<br/>Edit, circulate, delete"]
Registry --> Api["api.ts<br/>HTTP client"]
Drawer --> Api
Api --> Server["server.ts<br/>REST endpoints"]
```

**Diagram sources**
- [App.tsx:218-239](file://src/App.tsx#L218-L239)
- [BinderRegistryView.tsx:42-62](file://src/components/BinderRegistryView.tsx#L42-L62)
- [BinderDetailDrawer.tsx:32-39](file://src/components/BinderDetailDrawer.tsx#L32-L39)
- [api.ts:161-173](file://src/lib/api.ts#L161-L173)
- [server.ts:1708-1851](file://server.ts#L1708-L1851)

**Section sources**
- [BinderRegistryView.tsx:1-62](file://src/components/BinderRegistryView.tsx#L1-L62)
- [App.tsx:34-109](file://src/App.tsx#L34-L109)
- [api.ts:161-173](file://src/lib/api.ts#L161-L173)
- [types.ts:1-66](file://src/types.ts#L1-L66)

## Core Components
- BinderRegistryView: Renders the registry toolbar (search, filters, sort, view mode), filter panel, selection bar, bulk relocate dialog, table/grid views, and actions like CSV export and batch scanning.
- App: Holds global registry filters and sort state, loads reference data and filtered binders, debounces filter changes, and wires up navigation and refresh callbacks.
- api: Provides typed methods for listing binders with query parameters, updating/deleting binders, circulation actions, and bulk relocation.
- BinderDetailDrawer: Loads a single binder, edits indexed metadata, performs circulation actions (borrow/return/relocate/missing), and deletes records.
- server: Implements circulation and bulk relocate endpoints, updates binder status/location fields, and logs movements.

Key responsibilities:
- Search, filter, and sort are passed as props and applied by the parent when calling the backend.
- Selection and bulk operations are managed locally in the registry view and then sent to the backend via API calls.
- Status management and location tracking are enforced on the server during circulation and relocation.

**Section sources**
- [BinderRegistryView.tsx:63-155](file://src/components/BinderRegistryView.tsx#L63-L155)
- [App.tsx:75-98](file://src/App.tsx#L75-L98)
- [api.ts:161-173](file://src/lib/api.ts#L161-L173)
- [BinderDetailDrawer.tsx:101-164](file://src/components/BinderDetailDrawer.tsx#L101-L164)
- [server.ts:1708-1851](file://server.ts#L1708-L1851)

## Architecture Overview
The registry flow uses a parent-child pattern:
- App holds filter/sort state and fetches binders using `api.getBinders`.
- BinderRegistryView renders results and triggers events back to App or directly calls API for local actions like bulk relocate.
- BinderDetailDrawer handles per-binder CRUD and circulation, calling `api.updateBinder`, `api.circulateBinder`, and `api.deleteBinder`.
- Server endpoints enforce business rules and persist changes to the database.

```mermaid
sequenceDiagram
participant User as "User"
participant App as "App.tsx"
participant Registry as "BinderRegistryView.tsx"
participant Drawer as "BinderDetailDrawer.tsx"
participant Client as "api.ts"
participant Server as "server.ts"
User->>App : Open Binders view
App->>Client : getBinders({search,status,categoryId,cabinet,sortBy,sortDir})
Client->>Server : GET /api/binders?...
Server-->>Client : Binder[]
Client-->>App : Binder[]
App->>Registry : binders + filters + sort
User->>Registry : Select rows + Bulk Relocate
Registry->>Client : bulkRelocate(ids,targetLocationId)
Client->>Server : POST /api/binders/bulk-relocate
Server-->>Client : {updatedCount}
Client-->>Registry : updatedCount
Registry->>App : onRefresh()
User->>Registry : Click row
Registry->>App : onSelectBinder(binder)
App->>Drawer : open with binderId
Drawer->>Client : getBinderById(id)
Client->>Server : GET /api/binders/ : id
Server-->>Client : {binder, logs}
Client-->>Drawer : binder + logs
User->>Drawer : Circulate (borrow/return/relocate/missing)
Drawer->>Client : circulateBinder(id,payload)
Client->>Server : POST /api/binders/ : id/circulate
Server-->>Client : Binder
Client-->>Drawer : Binder
Drawer->>App : onUpdated()
```

**Diagram sources**
- [App.tsx:75-98](file://src/App.tsx#L75-L98)
- [BinderRegistryView.tsx:141-155](file://src/components/BinderRegistryView.tsx#L141-L155)
- [BinderDetailDrawer.tsx:66-87](file://src/components/BinderDetailDrawer.tsx#L66-L87)
- [api.ts:161-173](file://src/lib/api.ts#L161-L173)
- [api.ts:274-296](file://src/lib/api.ts#L274-L296)
- [server.ts:1708-1851](file://server.ts#L1708-L1851)

## Detailed Component Analysis

### Binder Listing Interface
- Search input: Updates `search` prop; App debounces and re-fetches binders with the current query.
- Filter panel: Status, Category, and Cabinet dropdowns. Active filter count is shown. Clear Filters resets all.
- Sort control: Toggles between Name and Updated with ascending/descending direction.
- View mode: Toggle between table and grid layouts.
- Export CSV: Exports selected binders if any, otherwise all displayed binders. Columns include code, token, title, unit/series codes, coverage, volume, category, location, status, borrower, due date, and update time.
- Batch scan shortcut: Navigates to batch scanner view.

```mermaid
flowchart TD
Start(["Open Registry"]) --> Toolbar["Toolbar: Search, Filter, Sort, View Mode"]
Toolbar --> Filters{"Filters active?"}
Filters --> |Yes| Apply["Apply filters to query"]
Filters --> |No| Skip["Skip filter params"]
Apply --> Fetch["Fetch binders via api.getBinders"]
Skip --> Fetch
Fetch --> Render["Render table or grid"]
Render --> Actions{"User action"}
Actions --> |Export| ExportCSV["downloadCsv(selected or all)"]
Actions --> |Bulk Relocate| Bulk["bulkRelocate(ids,target)"]
Actions --> |Select Row| OpenDrawer["onSelectBinder -> open detail drawer"]
ExportCSV --> End(["Done"])
Bulk --> Refresh["onRefresh()"]
OpenDrawer --> End
Refresh --> End
```

**Diagram sources**
- [BinderRegistryView.tsx:104-155](file://src/components/BinderRegistryView.tsx#L104-L155)
- [BinderRegistryView.tsx:157-315](file://src/components/BinderRegistryView.tsx#L157-L315)
- [BinderRegistryView.tsx:382-544](file://src/components/BinderRegistryView.tsx#L382-L544)
- [App.tsx:75-98](file://src/App.tsx#L75-L98)

**Section sources**
- [BinderRegistryView.tsx:157-315](file://src/components/BinderRegistryView.tsx#L157-L315)
- [BinderRegistryView.tsx:382-544](file://src/components/BinderRegistryView.tsx#L382-L544)
- [App.tsx:75-98](file://src/App.tsx#L75-L98)

### CRUD Operations
- Create: Not performed directly in this view. New binders are created through the batch scanner workflow, which commits items via `api.commitBatch` and refreshes the registry.
- Edit: Performed in the detail drawer. Indexed metadata (title, unit/series codes, date coverage, volume, category, notes, custom metadata) can be saved via `api.updateBinder`.
- Delete: Performed in the detail drawer with confirmation. Calls `api.deleteBinder` and closes the drawer after success.
- Bulk operations: Selection enables bulk relocate. Selected IDs are sent to `api.bulkRelocate(targetLocationId)`. After success, selections are cleared and the registry is refreshed.

```mermaid
classDiagram
class BinderRegistryView {
+binders
+loading
+locations
+categories
+selectedIds
+handleExportCsv()
+handleBulkRelocate()
}
class BinderDetailDrawer {
+binder
+logs
+handleSaveMetadata()
+handleCirculate(action)
+handleDelete()
}
class Api {
+getBinders(params)
+updateBinder(id,payload)
+deleteBinder(id)
+circulateBinder(id,payload)
+bulkRelocate(ids,target)
}
BinderRegistryView --> Api : "calls"
BinderDetailDrawer --> Api : "calls"
```

**Diagram sources**
- [BinderRegistryView.tsx:104-155](file://src/components/BinderRegistryView.tsx#L104-L155)
- [BinderDetailDrawer.tsx:101-164](file://src/components/BinderDetailDrawer.tsx#L101-L164)
- [api.ts:250-296](file://src/lib/api.ts#L250-L296)

**Section sources**
- [BinderRegistryView.tsx:104-155](file://src/components/BinderRegistryView.tsx#L104-L155)
- [BinderDetailDrawer.tsx:101-164](file://src/components/BinderDetailDrawer.tsx#L101-L164)
- [api.ts:250-296](file://src/lib/api.ts#L250-L296)

### Status Management System
- Status values: available, borrowed, relocated, missing.
- Borrowing sets status to borrowed, clears current shelf, and records borrower, department, and due date.
- Returning sets status to available, assigns destination shelf, and clears borrower fields.
- Relocating sets status to relocated and updates location.
- Marking missing sets status to missing and clears location.
- All circulation actions log movements with actor, department, due date, and notes.

```mermaid
stateDiagram-v2
[*] --> Available
Available --> Borrowed : "pull out / borrow"
Borrowed --> Available : "return to shelf"
Available --> Relocated : "relocate"
Borrowed --> Relocated : "relocate"
Available --> Missing : "mark missing"
Borrowed --> Missing : "mark missing"
Relocated --> Available : "return to shelf"
Relocated --> Borrowed : "pull out / borrow"
Missing --> Available : "return to shelf"
Missing --> Borrowed : "pull out / borrow"
```

**Diagram sources**
- [types.ts:1-10](file://src/types.ts#L1-L10)
- [server.ts:1708-1807](file://server.ts#L1708-L1807)

**Section sources**
- [types.ts:1-10](file://src/types.ts#L1-L10)
- [server.ts:1708-1807](file://server.ts#L1708-L1807)

### Location Tracking and Category Organization
- Locations: Each binder has a current location and home location. Returned binders default to the target shelf; relocating updates current location and sets status to relocated.
- Categories: Binders can be categorized; the registry shows category prefix/name and allows filtering by category.
- Cabinet filter: Derived from locations; used to filter binders by cabinet name.

```mermaid
erDiagram
BINDER {
int id PK
string binderCode
string qrToken
string title
string status
int location_id FK
int home_location_id FK
int category_id FK
string current_borrower
string borrower_dept
string due_date
datetime updated_at
}
LOCATION {
int id PK
string zone
string cabinet
string shelf
int capacity
}
CATEGORY {
int id PK
string name
string codePrefix
}
BINDER ||--o{ LOCATION : "current/home"
BINDER }o--|| CATEGORY : "belongs to"
```

**Diagram sources**
- [types.ts:12-32](file://src/types.ts#L12-L32)
- [types.ts:34-66](file://src/types.ts#L34-L66)
- [server.ts:1708-1807](file://server.ts#L1708-L1807)

**Section sources**
- [BinderRegistryView.tsx:71-75](file://src/components/BinderRegistryView.tsx#L71-L75)
- [BinderRegistryView.tsx:251-315](file://src/components/BinderRegistryView.tsx#L251-L315)
- [types.ts:12-32](file://src/types.ts#L12-L32)
- [types.ts:34-66](file://src/types.ts#L34-L66)

### Data Table Implementation
- Table columns: selection checkbox, binder name with thumbnail, binder ID, QR ID, status, category, cabinet/shelf, date coverage, updated timestamp.
- Loading states: Shows skeleton rows while loading.
- Empty state: Displays guidance and a link to start batch scanning.
- Grid view: Cards with cover thumbnail, code/token, title, status indicator, and location label.

```mermaid
flowchart TD
Load["Load binders"] --> CheckLoading{"Loading?"}
CheckLoading --> |Yes| Skeleton["Show skeleton rows"]
CheckLoading --> |No| CheckEmpty{"Any binders?"}
CheckEmpty --> |No| EmptyState["Show empty state + CTA"]
CheckEmpty --> |Yes| Rows["Map rows/cards"]
Rows --> Interact["Click row -> open detail"]
Rows --> Select["Checkbox -> toggle selection"]
```

**Diagram sources**
- [BinderRegistryView.tsx:382-544](file://src/components/BinderRegistryView.tsx#L382-L544)

**Section sources**
- [BinderRegistryView.tsx:382-544](file://src/components/BinderRegistryView.tsx#L382-L544)

### Pagination
- No explicit pagination controls are implemented in the registry view. The list displays all binders returned by the backend query. If large datasets are expected, consider adding pagination at the backend level and exposing page parameters in `BinderQueryParams`.

[No sources needed since this section provides general guidance]

### Export Functionality
- CSV export includes selected binders if any are selected; otherwise exports all displayed binders.
- Columns exported: binder code, QR token, title, unit code, series code, date coverage, volume info, category, location label, status, borrower, due date, updated timestamp.
- Uses a utility function to generate and download the CSV file.

**Section sources**
- [BinderRegistryView.tsx:104-139](file://src/components/BinderRegistryView.tsx#L104-L139)

### Real-Time Synchronization with Backend Database
- The registry does not implement live polling or WebSockets. Instead, it relies on explicit refresh:
  - Filter and sort changes trigger a debounced refetch via `api.getBinders`.
  - Bulk relocate and circulation actions call `onRefresh()` to reload reference data and filtered binders.
  - Detail drawer save/delete operations call `onUpdated()` to refresh the registry.

```mermaid
sequenceDiagram
participant User as "User"
participant Registry as "BinderRegistryView.tsx"
participant App as "App.tsx"
participant Api as "api.ts"
participant Server as "server.ts"
User->>Registry : Change filter/sort
Registry->>App : onSearchChange/onSortChange
App->>Api : getBinders(params)
Api->>Server : GET /api/binders?...
Server-->>Api : Binder[]
Api-->>App : Binder[]
App->>Registry : binders
User->>Registry : Bulk relocate
Registry->>Api : bulkRelocate(...)
Api->>Server : POST /api/binders/bulk-relocate
Server-->>Api : {updatedCount}
Api-->>Registry : updatedCount
Registry->>App : onRefresh()
App->>Api : getLocations/getCategories/getBinders
```

**Diagram sources**
- [App.tsx:75-98](file://src/App.tsx#L75-L98)
- [BinderRegistryView.tsx:141-155](file://src/components/BinderRegistryView.tsx#L141-L155)
- [api.ts:161-173](file://src/lib/api.ts#L161-L173)
- [api.ts:291-296](file://src/lib/api.ts#L291-L296)
- [server.ts:1809-1851](file://server.ts#L1809-L1851)

**Section sources**
- [App.tsx:75-98](file://src/App.tsx#L75-L98)
- [BinderRegistryView.tsx:141-155](file://src/components/BinderRegistryView.tsx#L141-L155)
- [api.ts:161-173](file://src/lib/api.ts#L161-L173)
- [api.ts:291-296](file://src/lib/api.ts#L291-L296)
- [server.ts:1809-1851](file://server.ts#L1809-L1851)

## Dependency Analysis
- BinderRegistryView depends on:
  - Types: `Binder`, `CategoryItem`, `LocationItem`
  - API client: `api.getBinders`, `api.bulkRelocate`
  - Utilities: `downloadCsv`, `formatShortDateTime`
  - Subcomponents: `CoverThumbnail`, `StatusIndicator`
- App depends on:
  - API client: `api.getLocations`, `api.getCategories`, `api.getBinders`
  - Child components: `BinderRegistryView`, `BinderDetailDrawer`, others
- BinderDetailDrawer depends on:
  - API client: `api.getBinderById`, `api.updateBinder`, `api.circulateBinder`, `api.deleteBinder`
- Server endpoints depend on:
  - Database schema and SQL statements for binders, locations, and circulation logs

```mermaid
graph LR
Registry["BinderRegistryView.tsx"] --> Types["types.ts"]
Registry --> Api["api.ts"]
Registry --> Utils["imageUtils.ts"]
Registry --> Cover["CoverThumbnail.tsx"]
Registry --> Status["StatusIndicator.tsx"]
App["App.tsx"] --> Api
App --> Registry
App --> Drawer["BinderDetailDrawer.tsx"]
Drawer --> Api
Api --> Server["server.ts"]
```

**Diagram sources**
- [BinderRegistryView.tsx:1-18](file://src/components/BinderRegistryView.tsx#L1-L18)
- [App.tsx:1-19](file://src/App.tsx#L1-L19)
- [BinderDetailDrawer.tsx:1-20](file://src/components/BinderDetailDrawer.tsx#L1-L20)
- [api.ts:1-15](file://src/lib/api.ts#L1-L15)
- [server.ts:1708-1851](file://server.ts#L1708-L1851)

**Section sources**
- [BinderRegistryView.tsx:1-18](file://src/components/BinderRegistryView.tsx#L1-L18)
- [App.tsx:1-19](file://src/App.tsx#L1-L19)
- [BinderDetailDrawer.tsx:1-20](file://src/components/BinderDetailDrawer.tsx#L1-L20)
- [api.ts:1-15](file://src/lib/api.ts#L1-L15)
- [server.ts:1708-1851](file://server.ts#L1708-L1851)

## Performance Considerations
- Debounced filter queries: App debounces filter changes to avoid excessive network requests.
- Local selection and bulk operations: Selection state is kept in-memory for responsiveness; only bulk relocate triggers a network call.
- Efficient column rendering: Table and grid render minimal text and thumbnails; avoid heavy computations in render loops.
- Potential improvements:
  - Add server-side pagination and infinite scrolling for large datasets.
  - Cache reference data (locations/categories) longer and invalidate on mutations.
  - Optimize image loading with lazy loading and appropriate sizing.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
- Network errors:
  - The API client throws an error when responses are not OK. Errors are surfaced in App’s load error state and in component-specific error messages.
- Invalid inputs:
  - Circulation actions validate required fields (e.g., borrower name for borrowing, target location for relocation). Server returns validation errors.
- Bulk relocate failures:
  - Ensure a valid target location exists and at least one binder is selected. Errors are displayed in the bulk relocate dialog.
- Refresh issues:
  - After mutations, ensure `onRefresh()` or `onUpdated()` is called to reload data.

**Section sources**
- [api.ts:17-30](file://src/lib/api.ts#L17-L30)
- [server.ts:1708-1851](file://server.ts#L1708-L1851)
- [BinderRegistryView.tsx:141-155](file://src/components/BinderRegistryView.tsx#L141-L155)
- [BinderDetailDrawer.tsx:101-164](file://src/components/BinderDetailDrawer.tsx#L101-L164)

## Conclusion
The Binder Registry View provides a comprehensive interface for managing physical binders with robust search, filtering, sorting, selection, and bulk operations. It integrates tightly with the detail drawer for editing and circulation, and relies on explicit refresh patterns for synchronization with the backend. Status management and location tracking are enforced server-side, ensuring consistent inventory state across the system.

[No sources needed since this section summarizes without analyzing specific files]