# Binder Registry View

<cite>
**Referenced Files in This Document**
- [BinderRegistryView.tsx](file://src/components/BinderRegistryView.tsx)
- [ListControls.tsx](file://src/components/ListControls.tsx)
- [App.tsx](file://src/App.tsx)
- [api.ts](file://src/lib/api.ts)
- [types.ts](file://src/types.ts)
- [binderFilters.ts](file://src/lib/binderFilters.ts)
- [filterPersistence.ts](file://src/lib/filterPersistence.ts)
- [BinderDetailDrawer.tsx](file://src/components/BinderDetailDrawer.tsx)
- [server.ts](file://server.ts)
</cite>

## Update Summary
**Changes Made**
- Added URL-based state management with parseLocationState function for shareable filter states
- Implemented comprehensive accessibility improvements with ARIA attributes and keyboard navigation throughout all components
- Integrated virtual scrolling implementation with visibleCount state for performance optimization on large datasets
- Enhanced list controls with proper label associations using useId() hooks for better screen reader support
- Improved error handling with role='alert' attributes for better accessibility compliance
- Added robust URL synchronization that mirrors filter state into browser history for sharing and bookmarking

## Table of Contents
1. [Introduction](#introduction)
2. [Project Structure](#project-structure)
3. [Core Components](#core-components)
4. [Architecture Overview](#architecture-overview)
5. [Detailed Component Analysis](#detailed-component-analysis)
6. [Dependency Analysis](#dependency-analysis)
7. [Performance Considerations](#performance-considerations)
8. [Accessibility Features](#accessibility-features)
9. [URL State Management](#url-state-management)
10. [Troubleshooting Guide](#troubleshooting-guide)
11. [Conclusion](#conclusion)

## Introduction
The Binder Registry View is the primary interface for browsing, searching, filtering, and managing physical binders. It provides a sophisticated data table with advanced filtering capabilities, supports search, status/category/cabinet filters, sorting, selection, CSV export, bulk operations, and integration with binder detail editing, circulation operations, and QR label printing. The component receives filtered data from the application root and delegates state changes to parent handlers that call backend APIs. Recent enhancements include URL-based state management, comprehensive accessibility improvements, virtual scrolling for performance optimization, and enhanced error handling.

## Project Structure
The registry feature spans several files:
- UI list and toolbar: `src/components/BinderRegistryView.tsx`
- Shared list controls: `src/components/ListControls.tsx`
- Parent orchestration and filter/sort state: `src/App.tsx`
- Data model types: `src/types.ts`
- Backend API client: `src/lib/api.ts`
- Filter utilities: `src/lib/binderFilters.ts`
- Filter persistence: `src/lib/filterPersistence.ts`
- Detail drawer for editing, circulation, and deletion: `src/components/BinderDetailDrawer.tsx`
- Server-side circulation and bulk relocate endpoints: `server.ts`

```mermaid
graph TB
App["App.tsx<br/>Parent state & routing"] --> Registry["BinderRegistryView.tsx<br/>List, filters, sort, selection, export"]
Registry --> ListControls["ListControls.tsx<br/>SortableTh, SortSelect, FilterSelect"]
Registry --> Filters["binderFilters.ts<br/>Filter logic & normalization"]
Registry --> Drawer["BinderDetailDrawer.tsx<br/>Edit, circulate, delete"]
Registry --> Api["api.ts<br/>HTTP client"]
App --> Persistence["filterPersistence.ts<br/>localStorage sync"]
App --> URL["URL State<br/>parseLocationState"]
Drawer --> Api
Api --> Server["server.ts<br/>REST endpoints"]
```

**Diagram sources**
- [App.tsx:79-129](file://src/App.tsx#L79-L129)
- [BinderRegistryView.tsx:75-98](file://src/components/BinderRegistryView.tsx#L75-L98)
- [ListControls.tsx:70-109](file://src/components/ListControls.tsx#L70-L109)
- [BinderDetailDrawer.tsx:32-39](file://src/components/BinderDetailDrawer.tsx#L32-L39)
- [api.ts:174-196](file://src/lib/api.ts#L174-L196)
- [filterPersistence.ts:6-29](file://src/lib/filterPersistence.ts#L6-L29)

**Section sources**
- [BinderRegistryView.tsx:1-98](file://src/components/BinderRegistryView.tsx#L1-L98)
- [ListControls.tsx:1-200](file://src/components/ListControls.tsx#L1-L200)
- [App.tsx:34-109](file://src/App.tsx#L34-L109)
- [api.ts:174-196](file://src/lib/api.ts#L174-L196)
- [binderFilters.ts:1-207](file://src/lib/binderFilters.ts#L1-L207)
- [filterPersistence.ts:1-30](file://src/lib/filterPersistence.ts#L1-L30)
- [types.ts:1-66](file://src/types.ts#L1-L66)

## Core Components
- BinderRegistryView: Renders the registry toolbar (search, filters, sort, view mode), expandable filter panel, per-column filter controls, selection bar, bulk operation dialogs, table/grid views, and actions like CSV export and batch scanning. Now includes virtual scrolling with visibleCount state for performance optimization.
- ListControls: Provides reusable list components including `SortableTh`, `SortSelect`, `FilterSelect`, `TextColumnFilter`, `PrefixExactColumnFilter`, `MultiSelectFilter`, `DateRangeFilter`, `LocationColumnFilter`, `ColumnFilterRow`, and `FilterSummaryBar`. Enhanced with proper ARIA attributes and keyboard navigation.
- App: Holds global registry filters and sort state, loads reference data and filtered binders, debounces filter changes, persists filter state, synchronizes with URL parameters, and wires up navigation and refresh callbacks.
- api: Provides typed methods for listing binders with query parameters, updating/deleting binders, circulation actions, and bulk operations including status changes, category reassignment, and loan creation.
- binderFilters: Contains filter state management, normalization, active filter detection, and residual client-side filtering logic.
- filterPersistence: Provides localStorage-backed filter persistence with fallback handling for unavailable storage.
- BinderDetailDrawer: Loads a single binder, edits indexed metadata, performs circulation actions (borrow/return/relocate/missing), and deletes records.
- server: Implements circulation and bulk relocate endpoints, updates binder status/location fields, and logs movements.

Key responsibilities:
- Search, filter, and sort are passed as props and applied by the parent when calling the backend.
- Selection and bulk operations are managed locally in the registry view and then sent to the backend via API calls.
- Status management and location tracking are enforced on the server during circulation and relocation.
- Per-column filters provide granular control over data presentation with both server-side and client-side filtering.
- URL state management enables shareable filter configurations through browser history.

**Section sources**
- [BinderRegistryView.tsx:75-98](file://src/components/BinderRegistryView.tsx#L75-L98)
- [ListControls.tsx:70-109](file://src/components/ListControls.tsx#L70-L109)
- [App.tsx:75-98](file://src/App.tsx#L75-L98)
- [api.ts:174-196](file://src/lib/api.ts#L174-L196)
- [binderFilters.ts:42-62](file://src/lib/binderFilters.ts#L42-L62)
- [filterPersistence.ts:6-29](file://src/lib/filterPersistence.ts#L6-L29)
- [BinderDetailDrawer.tsx:101-164](file://src/components/BinderDetailDrawer.tsx#L101-L164)
- [server.ts:1708-1851](file://server.ts#L1708-L1851)

## Architecture Overview
The registry flow uses a parent-child pattern with enhanced filtering capabilities and URL synchronization:
- App holds filter/sort state and fetches binders using `api.getBinders` with comprehensive query parameters.
- BinderRegistryView renders results and triggers events back to App or directly calls API for local actions like bulk operations.
- BinderDetailDrawer handles per-binder CRUD and circulation, calling `api.updateBinder`, `api.circulateBinder`, and `api.deleteBinder`.
- Server endpoints enforce business rules and persist changes to the database.
- Filter state is normalized and persisted across sessions for improved user experience.
- URL state management enables shareable filter configurations through browser history.

```mermaid
sequenceDiagram
participant User as "User"
participant App as "App.tsx"
participant URL as "URL State"
participant Registry as "BinderRegistryView.tsx"
participant Filters as "binderFilters.ts"
participant Drawer as "BinderDetailDrawer.tsx"
participant Client as "api.ts"
participant Server as "server.ts"
User->>App : Open Binders view
App->>URL : parseLocationState()
URL-->>App : Parsed URL params
App->>Client : getBinders({search,status,categoryId,cabinet,sortBy,sortDir,statusIn,categoryIds,...})
Client->>Server : GET /api/binders?...
Server-->>Client : Binder[]
Client-->>App : Binder[]
App->>URL : Sync URL params
App->>Filters : applyResidualBinderFilters(rows, columnFilters)
Filters-->>App : Filtered rows
App->>Registry : binders + filters + sort
User->>Registry : Apply per-column filters
Registry->>Filters : updateColumnFilters(patch)
Filters-->>Registry : Normalized filter state
Registry->>App : onColumnFiltersChange(next)
App->>Client : getBinders(updated params)
Client->>Server : GET /api/binders?updated_params
Server-->>Client : Updated Binder[]
Client-->>App : Updated Binder[]
App->>Registry : Updated binders
User->>Registry : Select rows + Bulk Operations
Registry->>Client : bulkStatus/bulkCategory/bulkLoan(ids,payload)
Client->>Server : POST /api/binders/bulk-*
Server-->>Client : {updatedCount}
Client-->>Registry : updatedCount
Registry->>App : onRefresh()
```

**Diagram sources**
- [App.tsx:79-129](file://src/App.tsx#L79-L129)
- [App.tsx:120-152](file://src/App.tsx#L120-L152)
- [BinderRegistryView.tsx:164-174](file://src/components/BinderRegistryView.tsx#L164-L174)
- [BinderDetailDrawer.tsx:66-87](file://src/components/BinderDetailDrawer.tsx#L66-87)
- [api.ts:174-196](file://src/lib/api.ts#L174-L196)
- [api.ts:321-356](file://src/lib/api.ts#L321-356)
- [binderFilters.ts:174-206](file://src/lib/binderFilters.ts#L174-L206)
- [server.ts:1708-1851](file://server.ts#L1708-L1851)

## Detailed Component Analysis

### Advanced Filtering Interface
The registry now features a sophisticated filtering system with multiple layers:

#### Legacy Filters
- Search input: Updates `search` prop; App debounces and re-fetches binders with the current query.
- Filter panel: Status, Category, and Cabinet dropdowns. Active filter count is shown. Clear Filters resets all.
- Sort control: Toggles between Name and Updated with ascending/descending direction.
- View mode: Toggle between table and grid layouts.

#### Per-Column Filter Controls
Each table column now has dedicated filter controls:
- **Title**: Text-based substring matching with `TextColumnFilter`
- **Binder Code**: Prefix or exact match with `PrefixExactColumnFilter`
- **QR Token**: Prefix or exact match with `PrefixExactColumnFilter`
- **Status**: Multi-select with facet counts using `MultiSelectFilter`
- **Category**: Multi-select with facet counts using `MultiSelectFilter`
- **Location**: Combined cabinet/shelf selection with `LocationColumnFilter`
- **Date Coverage**: Text-based substring matching
- **Due Date**: Date range filter with `DateRangeFilter`
- **Borrower**: Text-based substring matching
- **Created Date**: Date range filter with `DateRangeFilter`
- **Updated Date**: Date range filter with `DateRangeFilter`

```mermaid
flowchart TD
Start(["Open Registry"]) --> Toolbar["Toolbar: Search, Filter, Sort, View Mode"]
Toolbar --> ColumnFilters["Per-Column Filter Controls"]
ColumnFilters --> FilterTypes{"Filter Type"}
FilterTypes --> |Text| TextFilter["TextColumnFilter"]
FilterTypes --> |Prefix/Exact| PrefixFilter["PrefixExactColumnFilter"]
FilterTypes --> |Multi-Select| MultiFilter["MultiSelectFilter"]
FilterTypes --> |Date Range| DateFilter["DateRangeFilter"]
FilterTypes --> |Location| LocationFilter["LocationColumnFilter"]
TextFilter --> Apply["Apply to columnFilters"]
PrefixFilter --> Apply
MultiFilter --> Apply
DateFilter --> Apply
LocationFilter --> Apply
Apply --> Update["onColumnFiltersChange(next)"]
Update --> Fetch["App.loadFilteredBinders()"]
Fetch --> Server["GET /api/binders?columnFilters..."]
Server --> Render["Render filtered results"]
```

**Diagram sources**
- [BinderRegistryView.tsx:1013-1275](file://src/components/BinderRegistryView.tsx#L1013-L1275)
- [ListControls.tsx:287-628](file://src/components/ListControls.tsx#L287-L628)
- [App.tsx:120-152](file://src/App.tsx#L120-L152)

**Section sources**
- [BinderRegistryView.tsx:104-106](file://src/components/BinderRegistryView.tsx#L104-L106)
- [BinderRegistryView.tsx:186-197](file://src/components/BinderRegistryView.tsx#L186-L197)
- [BinderRegistryView.tsx:253-317](file://src/components/BinderRegistryView.tsx#L253-L317)
- [BinderRegistryView.tsx:1013-1275](file://src/components/BinderRegistryView.tsx#L1013-L1275)
- [ListControls.tsx:287-628](file://src/components/ListControls.tsx#L287-L628)

### Virtual Scrolling Implementation
The registry now implements virtual scrolling to optimize performance for large datasets:

- **Initial Load**: Only shows 50 binders initially (`INITIAL_VISIBLE_ROWS`)
- **Dynamic Loading**: "Show More Binders" button loads additional batches of 50 items
- **Performance Optimization**: Reduces DOM nodes and improves rendering performance
- **State Management**: Uses `visibleCount` state to track how many items to display
- **Responsive Design**: Automatically resets visible count when binders change

```mermaid
stateDiagram-v2
[*] --> InitialLoad : visibleCount = 50
InitialLoad --> DisplayFirstBatch : Show first 50 binders
DisplayFirstBatch --> LoadMore : Click "Show More"
LoadMore --> UpdateVisibleCount : visibleCount += 50
UpdateVisibleCount --> DisplayNextBatch : Show next 50 binders
DisplayNextBatch --> LoadMore : Continue loading
DisplayFirstBatch --> Reset : binders change
Reset --> InitialLoad : Reset to 50
```

**Diagram sources**
- [BinderRegistryView.tsx:51](file://src/components/BinderRegistryView.tsx#L51)
- [BinderRegistryView.tsx:104](file://src/components/BinderRegistryView.tsx#L104)
- [BinderRegistryView.tsx:136-140](file://src/components/BinderRegistryView.tsx#L136-L140)
- [BinderRegistryView.tsx:1421-1433](file://src/components/BinderRegistryView.tsx#L1421-L1433)

**Section sources**
- [BinderRegistryView.tsx:51](file://src/components/BinderRegistryView.tsx#L51)
- [BinderRegistryView.tsx:104](file://src/components/BinderRegistryView.tsx#L104)
- [BinderRegistryView.tsx:132-140](file://src/components/BinderRegistryView.tsx#L132-L140)
- [BinderRegistryView.tsx:1421-1433](file://src/components/BinderRegistryView.tsx#L1421-L1433)

### Filter State Management and Persistence
The filtering system includes robust state management with URL synchronization:
- Filter state is normalized using `normalizeBinderColumnFilters` to handle partial or invalid data.
- Active filter counting combines legacy filters (status, category, cabinet) with column filters.
- Filter summary bar shows active count, matching results, and total available.
- All filter state is persisted to localStorage and restored on app reload.
- URL parameters mirror filter state for shareable configurations.

```mermaid
stateDiagram-v2
[*] --> Initialized : loadRegistryFilterState()
Initialized --> Normalized : normalizeBinderColumnFilters()
Normalized --> Applied : applyResidualBinderFilters()
Applied --> Persisted : saveFilterState()
Persisted --> URLSync : window.history.replaceState()
URLSync --> Applied : onColumnFiltersChange()
Applied --> [*] : clearAllFilters()
```

**Diagram sources**
- [App.tsx:37-46](file://src/App.tsx#L37-L46)
- [App.tsx:89-97](file://src/App.tsx#L89-L97)
- [App.tsx:168-193](file://src/App.tsx#L168-L193)
- [binderFilters.ts:91-112](file://src/lib/binderFilters.ts#L91-L112)
- [binderFilters.ts:174-206](file://src/lib/binderFilters.ts#L174-L206)

**Section sources**
- [App.tsx:37-46](file://src/App.tsx#L37-L46)
- [App.tsx:89-97](file://src/App.tsx#L89-L97)
- [App.tsx:168-193](file://src/App.tsx#L168-L193)
- [binderFilters.ts:91-112](file://src/lib/binderFilters.ts#L91-L112)
- [binderFilters.ts:144-159](file://src/lib/binderFilters.ts#L144-L159)

### Enhanced Bulk Operations
The registry now supports comprehensive bulk operations beyond simple relocation:

#### Bulk Status Changes
- Change status of selected binders to available, borrowed, relocated, or missing.
- For borrowed status: requires borrower/handler name, optional department and due date.
- For relocated status: requires target cabinet and shelf.
- Includes preview showing before/after status for each binder.

#### Bulk Category Reassignment
- Move selected binders to a different category or unassign them.
- Supports 'none' option to clear category assignment.
- Optional actor name and notes for audit trail.

#### Bulk Loan Creation
- Check out multiple binders to a single borrower simultaneously.
- Supports department and due date for all loans.
- Creates individual circulation logs for each binder.

#### Bulk Export
- Export only selected binders to CSV format.
- Shows preview of selected items before export.

```mermaid
flowchart TD
Selection["Select Multiple Binders"] --> BulkMenu["Bulk Action Menu"]
BulkMenu --> Status["Change Status"]
BulkMenu --> Category["Reassign Category"]
BulkMenu --> Loan["Create Loan"]
BulkMenu --> Export["Export Selected"]
Status --> StatusDialog["Status Dialog with Validation"]
Category --> CategoryDialog["Category Dialog with Preview"]
Loan --> LoanDialog["Loan Dialog with Required Fields"]
Export --> ExportDialog["Export Confirmation"]
StatusDialog --> Validate["Validate Required Fields"]
CategoryDialog --> Validate
LoanDialog --> Validate
Validate --> Execute["Execute Bulk Operation"]
Execute --> Success["Show Success Toast"]
Success --> Refresh["Refresh Registry"]
```

**Diagram sources**
- [BinderRegistryView.tsx:305-371](file://src/components/BinderRegistryView.tsx#L305-L371)
- [BinderRegistryView.tsx:674-959](file://src/components/BinderRegistryView.tsx#L674-L959)

**Section sources**
- [BinderRegistryView.tsx:305-371](file://src/components/BinderRegistryView.tsx#L305-L371)
- [BinderRegistryView.tsx:674-959](file://src/components/BinderRegistryView.tsx#L674-L959)

### Total Binder Counts When Filtered
- The table header displays the number of currently visible binders.
- If the parent passes `totalCount`, the header shows "X of Y" where X is the current page result length and Y is the total matching the active filters.
- Filter summary bar shows active filter count, matching binder count, and total available.

**Section sources**
- [BinderRegistryView.tsx:984-998](file://src/components/BinderRegistryView.tsx#L984-L998)

### Hidden Item Counts When Filters Are Active
- The selection bar shows how many binders are selected.
- If selections include items not present in the current filtered view, the bar shows a hidden count indicating how many selected binders are excluded by active filters.
- Bulk operation dialogs also show hidden count information.

**Section sources**
- [BinderRegistryView.tsx:386](file://src/components/BinderRegistryView.tsx#L386)
- [BinderRegistryView.tsx:552-554](file://src/components/BinderRegistryView.tsx#L552-L554)
- [BinderRegistryView.tsx:1474-1476](file://src/components/BinderRegistryView.tsx#L1474-L1476)

### Consistent Filtering Behavior
- Active filter count is computed from status, category, cabinet filters plus per-column filters.
- The Filter button highlights when filters are active and shows the active count.
- Clear Filters resets all filters including per-column filters.
- Filter changes are passed to the parent, which applies them to the backend query.

**Section sources**
- [BinderRegistryView.tsx:158-174](file://src/components/BinderRegistryView.tsx#L158-L174)
- [BinderRegistryView.tsx:414-425](file://src/components/BinderRegistryView.tsx#L414-L425)

### CRUD Operations
- Create: Not performed directly in this view. New binders are created through the batch scanner workflow, which commits items via `api.commitBatch` and refreshes the registry.
- Edit: Performed in the detail drawer. Indexed metadata (title, unit/series codes, date coverage, volume, category, notes, custom metadata) can be saved via `api.updateBinder`.
- Delete: Performed in the detail drawer with confirmation. Calls `api.deleteBinder` and closes the drawer after success.
- Bulk operations: Enhanced with status changes, category reassignment, loan creation, and export functionality.

```mermaid
classDiagram
class BinderRegistryView {
+binders
+loading
+locations
+categories
+selectedIds
+columnFilters
+visibleCount
+handleExportCsv()
+handleBulkRelocate()
+handleBulkStatus()
+handleBulkCategory()
+handleBulkLoan()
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
+bulkStatus(ids,payload)
+bulkCategory(ids,payload)
+bulkLoan(ids,payload)
}
BinderRegistryView --> Api : "calls"
BinderDetailDrawer --> Api : "calls"
```

**Diagram sources**
- [BinderRegistryView.tsx:305-371](file://src/components/BinderRegistryView.tsx#L305-L371)
- [BinderDetailDrawer.tsx:101-164](file://src/components/BinderDetailDrawer.tsx#L101-L164)
- [api.ts:314-356](file://src/lib/api.ts#L314-L356)

**Section sources**
- [BinderRegistryView.tsx:305-371](file://src/components/BinderRegistryView.tsx#L305-L371)
- [BinderDetailDrawer.tsx:101-164](file://src/components/BinderDetailDrawer.tsx#L101-L164)
- [api.ts:314-356](file://src/lib/api.ts#L314-L356)

### Status Management System
- Status values: available, borrowed, relocated, missing.
- Borrowing sets status to borrowed, clears current shelf, and records borrower, department, and due date.
- Returning sets status to available, assigns destination shelf, and clears borrower fields.
- Relocating sets status to relocated and updates location.
- Marking missing sets status to missing and clears location.
- All circulation actions log movements with actor, department, due date, and notes.
- Bulk status changes support all status transitions with appropriate validation.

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
- Location filtering supports both cabinet and shelf selection with dependent filtering.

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
- Table columns: selection checkbox, binder name with thumbnail, binder ID, QR ID, status, category, cabinet/shelf, date coverage, due date, borrower, created timestamp, updated timestamp.
- Loading states: Shows skeleton rows while loading.
- Empty state: Displays guidance and a link to start batch scanning.
- Grid view: Cards with cover thumbnail, code/token, title, status indicator, and location label.
- Per-column filter row with dedicated controls for each column type.
- Virtual scrolling with "Show More" buttons for large datasets.

```mermaid
flowchart TD
Load["Load binders"] --> CheckLoading{"Loading?"}
CheckLoading --> |Yes| Skeleton["Show skeleton rows"]
CheckLoading --> |No| CheckEmpty{"Any binders?"}
CheckEmpty --> |No| EmptyState["Show empty state + CTA"]
CheckEmpty --> |Yes| Rows["Map visibleBinders"]
Rows --> FilterRow["Render per-column filter controls"]
FilterRow --> Interact["Click row -> open detail"]
Rows --> Select["Checkbox -> toggle selection"]
Rows --> LoadMore["Show More button if remaining > 0"]
```

**Diagram sources**
- [BinderRegistryView.tsx:1277-1389](file://src/components/BinderRegistryView.tsx#L1277-L1389)

**Section sources**
- [BinderRegistryView.tsx:1277-1389](file://src/components/BinderRegistryView.tsx#L1277-L1389)

### Pagination
- No explicit pagination controls are implemented in the registry view. Instead, virtual scrolling with "Show More" buttons provides progressive loading of large datasets. The list displays binders returned by the backend query in batches of 50 items.

### Export Functionality
- CSV export includes selected binders if any are selected; otherwise exports all displayed binders.
- Columns exported: binder code, QR token, title, unit code, series code, date coverage, volume info, category, location label, status, borrower, due date, updated timestamp.
- Uses a utility function to generate and download the CSV file.
- Bulk export dialog shows preview of selected items before export.

**Section sources**
- [BinderRegistryView.tsx:221-259](file://src/components/BinderRegistryView.tsx#L221-L259)
- [BinderRegistryView.tsx:934-959](file://src/components/BinderRegistryView.tsx#L934-L959)

### Real-Time Synchronization with Backend Database
- The registry does not implement live polling or WebSockets. Instead, it relies on explicit refresh:
  - Filter and sort changes trigger a debounced refetch via `api.getBinders`.
  - Bulk operations and circulation actions call `onRefresh()` to reload reference data and filtered binders.
  - Detail drawer save/delete operations call `onUpdated()` to refresh the registry.
  - Filter state is persisted and restored automatically.
  - URL parameters are synchronized with filter state for shareable configurations.

```mermaid
sequenceDiagram
participant User as "User"
participant Registry as "BinderRegistryView.tsx"
participant App as "App.tsx"
participant URL as "URL State"
participant Api as "api.ts"
participant Server as "server.ts"
User->>Registry : Change filter/sort
Registry->>App : onSearchChange/onSortChange/onColumnFiltersChange
App->>URL : window.history.replaceState()
App->>Api : getBinders(params)
Api->>Server : GET /api/binders?...
Server-->>Api : Binder[]
Api-->>App : Binder[]
App->>Registry : binders
User->>Registry : Bulk operations
Registry->>Api : bulkStatus/bulkCategory/bulkLoan(...)
Api->>Server : POST /api/binders/bulk-*
Server-->>Api : {updatedCount}
Api-->>Registry : updatedCount
Registry->>App : onRefresh()
App->>Api : getLocations/getCategories/getBinders
```

**Diagram sources**
- [App.tsx:120-152](file://src/App.tsx#L120-L152)
- [App.tsx:168-193](file://src/App.tsx#L168-L193)
- [BinderRegistryView.tsx:141-155](file://src/components/BinderRegistryView.tsx#L141-L155)
- [api.ts:174-196](file://src/lib/api.ts#L174-L196)
- [api.ts:321-356](file://src/lib/api.ts#L321-L356)
- [server.ts:1809-1851](file://server.ts#L1809-L1851)

**Section sources**
- [App.tsx:120-152](file://src/App.tsx#L120-L152)
- [App.tsx:168-193](file://src/App.tsx#L168-L193)
- [BinderRegistryView.tsx:141-155](file://src/components/BinderRegistryView.tsx#L141-L155)
- [api.ts:174-196](file://src/lib/api.ts#L174-L196)
- [api.ts:321-356](file://src/lib/api.ts#L321-L356)
- [server.ts:1809-1851](file://server.ts#L1809-L1851)

## Dependency Analysis
- BinderRegistryView depends on:
  - Types: `Binder`, `CategoryItem`, `LocationItem`
  - API client: `api.getBinders`, `api.bulkRelocate`, `api.bulkStatus`, `api.bulkCategory`, `api.bulkLoan`
  - Utilities: `downloadCsv`, `formatShortDateTime`
  - Filter utilities: `countActiveBinderColumnFilters`, `createEmptyBinderColumnFilters`, `hasActiveColumnFilter`
  - Subcomponents: `CoverThumbnail`, `StatusIndicator`, `SortableTh`, `SortSelect`, `TextColumnFilter`, `PrefixExactColumnFilter`, `MultiSelectFilter`, `DateRangeFilter`, `LocationColumnFilter`, `ColumnFilterRow`, `FilterSummaryBar`
- ListControls provides reusable sorting and filtering UI primitives with enhanced accessibility.
- App depends on:
  - API client: `api.getLocations`, `api.getCategories`, `api.getBinders`
  - Filter utilities: `applyResidualBinderFilters`, `normalizeBinderColumnFilters`
  - Filter persistence: `loadFilterState`, `saveFilterState`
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
Registry --> ListControls["ListControls.tsx"]
Registry --> Filters["binderFilters.ts"]
App["App.tsx"] --> Api
App --> Registry
App --> Filters
App --> Persistence["filterPersistence.ts"]
App --> URL["URL State"]
App --> Drawer["BinderDetailDrawer.tsx"]
Drawer --> Api
Api --> Server["server.ts"]
```

**Diagram sources**
- [BinderRegistryView.tsx:1-39](file://src/components/BinderRegistryView.tsx#L1-L39)
- [ListControls.tsx:1-200](file://src/components/ListControls.tsx#L1-L200)
- [App.tsx:1-25](file://src/App.tsx#L1-L25)
- [BinderDetailDrawer.tsx:1-20](file://src/components/BinderDetailDrawer.tsx#L1-L20)
- [api.ts:1-17](file://src/lib/api.ts#L1-L17)
- [filterPersistence.ts:1-30](file://src/lib/filterPersistence.ts#L1-L30)
- [server.ts:1708-1851](file://server.ts#L1708-L1851)

**Section sources**
- [BinderRegistryView.tsx:1-39](file://src/components/BinderRegistryView.tsx#L1-L39)
- [ListControls.tsx:1-200](file://src/components/ListControls.tsx#L1-L200)
- [App.tsx:1-25](file://src/App.tsx#L1-L25)
- [BinderDetailDrawer.tsx:1-20](file://src/components/BinderDetailDrawer.tsx#L1-L20)
- [api.ts:1-17](file://src/lib/api.ts#L1-L17)
- [filterPersistence.ts:1-30](file://src/lib/filterPersistence.ts#L1-L30)
- [server.ts:1708-1851](file://server.ts#L1708-L1851)

## Performance Considerations
- Debounced filter queries: App debounces filter changes to avoid excessive network requests.
- Local selection and bulk operations: Selection state is kept in-memory for responsiveness; only bulk operations trigger network calls.
- Efficient column rendering: Table and grid render minimal text and thumbnails; avoid heavy computations in render loops.
- Sortable headers: `SortableTh` avoids unnecessary re-renders by computing active state locally.
- Filter optimization: Per-column filters use both server-side and client-side filtering for optimal performance.
- Facet counts: Computed once using `useMemo` to avoid recalculation on every render.
- Virtual scrolling: Only renders visible binders (default 50) to improve performance on large datasets.
- Potential improvements:
  - Add server-side pagination and infinite scrolling for large datasets.
  - Cache reference data (locations/categories) longer and invalidate on mutations.
  - Optimize image loading with lazy loading and appropriate sizing.
  - Implement virtual scrolling for large result sets (already implemented).

## Accessibility Features
The registry now includes comprehensive accessibility improvements:

### ARIA Attributes and Labels
- All interactive elements have proper `aria-label` attributes for screen readers
- Form inputs use `aria-labelledby` for proper association with labels
- Buttons include descriptive `aria-label` attributes
- Status indicators use `role="status"` and `aria-live="polite"` for dynamic content
- Error messages use `role="alert"` for immediate announcement

### Keyboard Navigation
- Full keyboard navigation support throughout all components
- Tab order follows logical reading sequence
- Escape key closes modals and dialogs
- Focus management ensures proper focus trapping in dialogs
- Skip links and focus indicators for visual feedback

### Screen Reader Support
- Proper semantic HTML structure with meaningful headings
- Descriptive alt text for images and icons
- Live regions announce dynamic content changes
- ARIA roles and states properly set for complex interactions
- Label associations using `useId()` hooks for consistent IDs

### Visual Accessibility
- High contrast color schemes with proper color ratios
- Focus indicators with visible outlines
- Responsive design that works at various zoom levels
- Reduced motion support for animations
- Proper spacing and typography for readability

**Section sources**
- [BinderRegistryView.tsx:415-426](file://src/components/BinderRegistryView.tsx#L415-L426)
- [BinderRegistryView.tsx:995-1013](file://src/components/BinderRegistryView.tsx#L995-L1013)
- [BinderRegistryView.tsx:1506-1554](file://src/components/BinderRegistryView.tsx#L1506-L1554)
- [ListControls.tsx:156-193](file://src/components/ListControls.tsx#L156-L193)
- [ListControls.tsx:254-321](file://src/components/ListControls.tsx#L254-L321)

## URL State Management
The registry now implements comprehensive URL-based state management:

### URL Synchronization
- Filter state is mirrored into URL parameters for shareable configurations
- URL parameters include: search query, status filter, category filter, cabinet filter, column filters, sort settings
- Browser history is updated automatically using `window.history.replaceState()`
- Back/forward navigation preserves filter state

### Parse Location State
- `parseLocationState()` function extracts and validates URL parameters
- Handles malformed or invalid parameters gracefully with fallback defaults
- Supports JSON-encoded column filters for complex filter combinations
- Validates enum values and numeric types for safety

### Shareable Configurations
- Users can share specific filter configurations via URL
- Bookmarked URLs preserve complex filter combinations
- Deep linking to specific views with filters enabled
- Cross-session persistence through localStorage backup

```mermaid
flowchart TD
UserAction["User modifies filters"] --> UpdateState["Update React state"]
UpdateState --> SaveLocal["saveFilterState()"]
UpdateState --> UpdateURL["window.history.replaceState()"]
UpdateURL --> SyncParams["Sync URL parameters"]
SyncParams --> Shareable["Shareable URL"]
LoadPage["Load page with URL"] --> ParseURL["parseLocationState()"]
ParseURL --> ExtractParams["Extract & validate params"]
ExtractParams --> SetDefaults["Set validated defaults"]
SetDefaults --> Initialize["Initialize app state"]
```

**Diagram sources**
- [App.tsx:79-129](file://src/App.tsx#L79-L129)
- [App.tsx:168-193](file://src/App.tsx#L168-L193)

**Section sources**
- [App.tsx:79-129](file://src/App.tsx#L79-L129)
- [App.tsx:168-193](file://src/App.tsx#L168-L193)

## Troubleshooting Guide
- Network errors:
  - The API client throws an error when responses are not OK. Errors are surfaced in App's load error state and in component-specific error messages.
- Invalid inputs:
  - Circulation actions validate required fields (e.g., borrower name for borrowing, target location for relocation). Server returns validation errors.
  - Bulk operations validate required fields and show appropriate error messages.
- Bulk operation failures:
  - Ensure valid target locations exist and at least one binder is selected. Errors are displayed in the bulk operation dialogs.
  - Status changes require appropriate additional fields (borrower for borrowed, target location for relocated).
- Refresh issues:
  - After mutations, ensure `onRefresh()` or `onUpdated()` is called to reload data.
- Sorting inconsistencies:
  - Verify that `sortBy` and `sortDir` are passed to the backend query and that `SortableTh` columns use the same `column` keys.
- Filter count mismatches:
  - Confirm that `activeFilterCount` reflects status, category, cabinet, and per-column filters and that Clear Filters resets all.
- Filter persistence issues:
  - Check that filter state is properly normalized and persisted to localStorage.
  - Verify that `normalizeBinderColumnFilters` handles edge cases correctly.
- URL state issues:
  - Ensure URL parameters are properly encoded and decoded.
  - Check that `parseLocationState()` handles malformed parameters gracefully.
  - Verify that `window.history.replaceState()` is supported in the target environment.
- Virtual scrolling problems:
  - Ensure `visibleCount` state is properly reset when binders change.
  - Check that "Show More" buttons appear when there are remaining binders.
  - Verify that virtual scrolling doesn't interfere with selection state.
- Accessibility issues:
  - Test with screen readers to ensure proper announcements.
  - Verify keyboard navigation works throughout all components.
  - Check that ARIA attributes are properly set on all interactive elements.

**Section sources**
- [api.ts:19-32](file://src/lib/api.ts#L19-L32)
- [server.ts:1708-1851](file://server.ts#L1708-L1851)
- [BinderRegistryView.tsx:141-155](file://src/components/BinderRegistryView.tsx#L141-L155)
- [BinderDetailDrawer.tsx:101-164](file://src/components/BinderDetailDrawer.tsx#L101-L164)
- [BinderRegistryView.tsx:158-174](file://src/components/BinderRegistryView.tsx#L158-L174)
- [BinderRegistryView.tsx:1013-1275](file://src/components/BinderRegistryView.tsx#L1013-L1275)
- [binderFilters.ts:91-112](file://src/lib/binderFilters.ts#L91-L112)
- [App.tsx:79-129](file://src/App.tsx#L79-L129)

## Conclusion
The Binder Registry View provides a comprehensive interface for managing physical binders with robust search, advanced filtering, sorting, selection, and extensive bulk operations. The sophisticated filtering system with per-column controls, facet counts, and persistent state significantly enhances the user experience for working with large binder inventories. Integration with the detail drawer for editing and circulation, combined with explicit refresh patterns for synchronization with the backend, ensures consistent inventory state across the system. Status management and location tracking are enforced server-side, while the new bulk operations (status changes, category reassignment, loan creation, and export) provide powerful tools for efficient binder management.

Recent enhancements include URL-based state management that enables shareable filter configurations, comprehensive accessibility improvements with ARIA attributes and keyboard navigation, virtual scrolling implementation for performance optimization on large datasets, enhanced list controls with proper label associations, and improved error handling with role='alert' attributes. These improvements make the registry more accessible, performant, and user-friendly while maintaining backward compatibility with existing functionality. The addition of sortable column headers, total binder counts when filtered, hidden item counts when filters are active, and comprehensive filter controls improves clarity and consistency for users working with complex binder inventories.