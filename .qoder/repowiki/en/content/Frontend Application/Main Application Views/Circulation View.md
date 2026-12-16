# Circulation View

<cite>
**Referenced Files in This Document**
- [CirculationView.tsx](file://src/components/CirculationView.tsx)
- [BinderDetailDrawer.tsx](file://src/components/BinderDetailDrawer.tsx)
- [api.ts](file://src/lib/api.ts)
- [types.ts](file://src/types.ts)
- [imageUtils.ts](file://src/lib/imageUtils.ts)
- [listQuery.ts](file://src/lib/listQuery.ts)
- [listSort.ts](file://src/lib/listSort.ts)
- [ListControls.tsx](file://src/components/ListControls.tsx)
- [server.ts](file://server.ts)
- [005-circulation-log-actions.ts](file://migrations/005-circulation-log-actions.ts)
</cite>

## Table of Contents
1. [Introduction](#introduction)
2. [Project Structure](#project-structure)
3. [Core Components](#core-components)
4. [Architecture Overview](#architecture-overview)
5. [Detailed Component Analysis](#detailed-component-analysis)
6. [Search and Sort Capabilities](#search-and-sort-capabilities)
7. [Virtual Scrolling Implementation](#virtual-scrolling-implementation)
8. [Dependency Analysis](#dependency-analysis)
9. [Performance Considerations](#performance-considerations)
10. [Troubleshooting Guide](#troubleshooting-guide)
11. [Conclusion](#conclusion)

## Introduction
The Circulation View provides a focused interface for managing the borrowing and return lifecycle of physical binders. It supports check-in/check-out operations, due date management, borrower tracking, an audit trail through circulation history logs, status updates, and reporting capabilities. The component integrates with a binder registry to reflect real-time status changes and exposes endpoints that power overdue detection, movement ledgers, and analytics. The view implements comprehensive search and sort capabilities across multiple fields with a centralized sorting system, enabling users to efficiently filter and organize circulation data. The circulation log actions have been expanded to include 'categorized' for bulk category reassignment operations. **Enhanced Performance**: The view now implements dual virtual scrolling for both active loans and circulation history logs with separate visible count controls, improving performance when dealing with large datasets by only rendering currently visible content while maintaining progressive loading capabilities.

## Project Structure
The Circulation View is implemented as a React component that:
- Displays currently borrowed or overdue binders with advanced filtering
- Provides quick-return actions with enhanced user feedback
- Shows a complete movement ledger with search and sort functionality
- Calls API methods to perform circulation actions and fetch logs with query parameters
- Uses shared utilities for formatting dates, computing overdue status, and handling search/sort operations
- Integrates reusable list controls for consistent UI patterns
- Implements dual virtual scrolling for optimal performance with large datasets

```mermaid
graph TB
CV["CirculationView.tsx"] --> API["lib/api.ts"]
CV --> TYPES["types.ts"]
CV --> UTILS["lib/imageUtils.ts"]
CV --> LISTQUERY["lib/listQuery.ts"]
CV --> LISTSORT["lib/listSort.ts"]
CV --> LISTCONTROLS["components/ListControls.tsx"]
API --> SERVER["server.ts"]
BDD["BinderDetailDrawer.tsx"] --> API
BDD --> TYPES
BDD --> UTILS
MIGRATION["migrations/005-circulation-log-actions.ts"] --> SERVER
```

**Diagram sources**
- [CirculationView.tsx:1-443](file://src/components/CirculationView.tsx#L1-L443)
- [BinderDetailDrawer.tsx:1-671](file://src/components/BinderDetailDrawer.tsx#L1-L671)
- [api.ts:1-462](file://src/lib/api.ts#L1-L462)
- [types.ts:1-282](file://src/types.ts#L1-L282)
- [imageUtils.ts:1-475](file://src/lib/imageUtils.ts#L1-L475)
- [listQuery.ts:1-84](file://src/lib/listQuery.ts#L1-L84)
- [listSort.ts:1-51](file://src/lib/listSort.ts#L1-L51)
- [ListControls.tsx:1-752](file://src/components/ListControls.tsx#L1-L752)
- [server.ts:1-2803](file://server.ts#L1-L2803)
- [005-circulation-log-actions.ts:1-38](file://migrations/005-circulation-log-actions.ts#L1-L38)

**Section sources**
- [CirculationView.tsx:1-443](file://src/components/CirculationView.tsx#L1-L443)
- [BinderDetailDrawer.tsx:1-671](file://src/components/BinderDetailDrawer.tsx#L1-L671)
- [api.ts:1-462](file://src/lib/api.ts#L1-L462)
- [types.ts:1-282](file://src/types.ts#L1-L282)
- [imageUtils.ts:1-475](file://src/lib/imageUtils.ts#L1-L475)
- [listQuery.ts:1-84](file://src/lib/listQuery.ts#L1-L84)
- [listSort.ts:1-51](file://src/lib/listSort.ts#L1-L51)
- [ListControls.tsx:1-752](file://src/components/ListControls.tsx#L1-L752)
- [server.ts:1-2803](file://server.ts#L1-L2803)
- [005-circulation-log-actions.ts:1-38](file://migrations/005-circulation-log-actions.ts#L1-L38)

## Core Components
- **CirculationView**: Main UI for active loans, overdue list, and full movement ledger. Supports filtering logs by action (including the new 'categorized' action), multi-field search, and column-based sorting with persistent state. **Enhanced**: Now implements dual virtual scrolling with separate visible count controls for both active loans and circulation history logs.
- **BinderDetailDrawer**: Detailed binder inspector with circulation operations (borrow, return, relocate, mark missing), metadata editing, and per-binder circulation timeline.
- **api.ts**: Client-side HTTP client exposing methods for binder queries, circulation actions, logs with search/sort parameters, audits, and reports.
- **types.ts**: Shared TypeScript interfaces for Binder, CirculationLog, ReportsSummary, and related models. **Updated**: CirculationAction type now includes 'categorized'.
- **imageUtils.ts**: Utilities for date formatting, overdue computation, QR handling, and CSV export.
- **listQuery.ts**: Centralized search and sort helpers providing `matchesSearch`, `sortRows`, and `flipSort` functions for consistent behavior across views.
- **listSort.ts**: Single source of truth for sortable columns with SQL expressions, shared between server and client implementations.
- **ListControls.tsx**: Reusable UI components including `ListToolbar`, `SortableTh`, `SortSelect`, and `FilterSelect` for consistent search and sort interactions.
- **server.ts**: Express backend implementing binder CRUD, circulation actions, global circulation log with search/sort support, audits, and reports endpoints. **Updated**: Added bulk category reassignment endpoint with 'categorized' action logging.

Key responsibilities:
- Borrowing workflow: capture borrower name, department, due date, notes; set status to borrowed; record movement log.
- Return workflow: clear borrower fields; set destination location; update status to available; record movement log.
- Overdue detection: compute based on current date vs due date for borrowed items.
- Audit trail: persist every circulation action with actor, department, locations, due date, and notes. **Updated**: Now includes 'categorized' action for bulk category reassignments.
- Reporting: aggregate totals, category distribution, cabinet capacity, and recent movements.
- **Enhanced Search & Sort**: Multi-field text search across title, ID, borrower, department, and location; column-based sorting with direction toggling; server-side pagination limited to 250 entries.
- **Dual Virtual Scrolling**: Separate visible count controls for active loans and circulation history logs, progressively loading data while maintaining optimal performance.

**Section sources**
- [CirculationView.tsx:1-443](file://src/components/CirculationView.tsx#L1-L443)
- [BinderDetailDrawer.tsx:1-671](file://src/components/BinderDetailDrawer.tsx#L1-L671)
- [api.ts:1-462](file://src/lib/api.ts#L1-L462)
- [types.ts:1-282](file://src/types.ts#L1-L282)
- [imageUtils.ts:1-475](file://src/lib/imageUtils.ts#L1-L475)
- [listQuery.ts:1-84](file://src/lib/listQuery.ts#L1-L84)
- [listSort.ts:1-51](file://src/lib/listSort.ts#L1-L51)
- [ListControls.tsx:1-752](file://src/components/ListControls.tsx#L1-L752)
- [server.ts:1-2803](file://server.ts#L1-L2803)
- [005-circulation-log-actions.ts:1-38](file://migrations/005-circulation-log-actions.ts#L1-L38)

## Architecture Overview
The Circulation View follows a layered architecture with enhanced search and sort capabilities:
- Presentation layer: React components render tables, forms, timelines, and reusable list controls with search and sort interactions.
- Service layer: api.ts encapsulates HTTP calls with query parameter building for search and sort operations.
- Domain layer: types.ts defines data contracts used across UI and services.
- Query layer: listQuery.ts and listSort.ts provide centralized search and sort logic shared between client and server.
- Persistence layer: server.ts uses SQLite via better-sqlql3 to store binders, locations, categories, circulation logs, audits, and reports with search and sort support. **Updated**: Database schema now supports the 'categorized' action type through migration 005.

```mermaid
sequenceDiagram
participant User as "User"
participant CV as "CirculationView.tsx"
participant API as "lib/api.ts"
participant S as "server.ts"
participant DB as "SQLite"
User->>CV : Open Circulation View
CV->>API : getCirculationLogs(actionFilter, {search, sortBy, sortDir})
API->>S : GET /api/circulation?action=...&search=...&sortBy=...&sortDir=...
S->>DB : Query circulation_logs + binders + locations with WHERE/ORDER BY
DB-->>S : Rows (LIMIT 250)
S-->>API : CirculationLog[]
API-->>CV : Logs
CV->>CV : Render Movement Ledger with search results
User->>CV : Type search query or click column header
CV->>API : getCirculationLogs(actionFilter, {search, sortBy, sortDir})
API->>S : GET /api/circulation?search=...&sortBy=...&sortDir=...
S->>DB : Query with updated WHERE/ORDER BY clauses
DB-->>S : Filtered and sorted rows
S-->>API : Updated CirculationLog[]
API-->>CV : Refreshed logs
CV->>CV : Update display with new results
```

**Diagram sources**
- [CirculationView.tsx:86-105](file://src/components/CirculationView.tsx#L86-L105)
- [api.ts:409-420](file://src/lib/api.ts#L409-L420)
- [server.ts:2041-2112](file://server.ts#L2041-L2112)

## Detailed Component Analysis

### CirculationView Component
Responsibilities:
- Compute borrowed and overdue binders from props with enhanced filtering
- Load circulation logs filtered by action with search and sort parameters
- Provide quick-return action for borrowed binders with loading states
- Render two main sections with full search and sort capabilities:
  - Active borrowed/overdue table with searchable fields and sortable columns
  - Complete movement ledger with multi-field search, action filtering, and column sorting
- **Enhanced**: Implement dual virtual scrolling with separate visible count controls for optimal performance

Data flow:
- useEffect triggers loadLogs when mode, actionFilter, logSearch, or logSort change
- handleQuickReturn calls api.circulateBinder with action 'returned' and targetLocationId from binder.homeLocationId
- After successful return, onRefresh is called to refresh parent state
- useMemo computes activeLoans with search filtering and sorting using LOAN_ACCESSORS
- **New**: Separate state management for visibleLoanCount and visibleLogCount enables independent pagination

Overdue logic:
- isBinderOverdue compares current date with dueDate for borrowed binders

Movement ledger:
- Filters logs by action using getCirculationLogs with search and sort parameters
- Displays formatted timestamps and human-readable movement labels
- Supports searching across binder code, title, actor name, department, notes, and action
- **Updated**: Action filter dropdown now includes 'categorized' option for Category Changed events

Error handling:
- Loading states for logs with request sequence validation
- Empty states for no logs or no active loans with contextual messages

```mermaid
flowchart TD
Start(["Open Circulation View"]) --> ModeCheck{"Mode == 'circulation'?"}
ModeCheck --> |Yes| LoadLogs["Load circulation logs<br/>getCirculationLogs(actionFilter, {search, sortBy, sortDir})"]
ModeCheck --> |No| SkipLogs["Skip logs loading"]
LoadLogs --> RenderLedger["Render Movement Ledger with search/sort"]
SkipLogs --> RenderLedger
RenderLedger --> UserAction{"User searches or sorts"}
UserAction --> |Search| UpdateSearch["Update logSearch state"]
UserAction --> |Sort| UpdateSort["Update logSort state"]
UpdateSearch --> ReloadLogs["Reload logs with search params"]
UpdateSort --> ReloadLogs
ReloadLogs --> DisplayResults["Display filtered/sorted results"]
UserAction --> |Click Return| QuickReturn["api.circulateBinder(id, {action:'returned', targetLocationId, notes})"]
QuickReturn --> Refresh["onRefresh()"]
Refresh --> End(["Updated UI"])
DisplayResults --> End
UserAction --> |Show More Loans| IncrementLoans["setVisibleLoanCount(count + 50)"]
UserAction --> |Show More Events| IncrementLogs["setVisibleLogCount(count + 50)"]
IncrementLoans --> DisplayResults
IncrementLogs --> DisplayResults
```

**Diagram sources**
- [CirculationView.tsx:86-105](file://src/components/CirculationView.tsx#L86-L105)
- [CirculationView.tsx:107-119](file://src/components/CirculationView.tsx#L107-L119)
- [CirculationView.tsx:124-149](file://src/components/CirculationView.tsx#L124-L149)
- [CirculationView.tsx:291-303](file://src/components/CirculationView.tsx#L291-L303)
- [CirculationView.tsx:422-434](file://src/components/CirculationView.tsx#L422-L434)

**Section sources**
- [CirculationView.tsx:1-443](file://src/components/CirculationView.tsx#L1-L443)
- [imageUtils.ts:438-456](file://src/lib/imageUtils.ts#L438-L456)

### BinderDetailDrawer Component
Responsibilities:
- Fetch binder details and circulation timeline
- Provide circulation operation panels: borrow, return, relocate, mark missing
- Save metadata edits
- Display per-binder circulation history

Borrow workflow:
- Captures borrower name (required), department, due date, and notes
- Calls api.circulateBinder with action 'borrowed'
- Updates local binder state and reloads detail view

Return workflow:
- Selects destination location from locations list
- Calls api.circulateBinder with action 'returned'
- Clears borrower fields and sets status to available

Relocate workflow:
- Requires target location
- Calls api.circulateBinder with action 'relocated'

Mark missing:
- Sets status to missing without requiring location

Audit trail:
- Displays chronological circulation logs with actor, department, movement, due date, and notes

```mermaid
sequenceDiagram
participant User as "User"
participant BDD as "BinderDetailDrawer.tsx"
participant API as "lib/api.ts"
participant S as "server.ts"
participant DB as "SQLite"
User->>BDD : Open binder detail
BDD->>API : getBinderById(id)
API->>S : GET /api/binders/ : id
S->>DB : SELECT binder + circulation_logs
DB-->>S : Binder + Logs
S-->>API : {binder, logs}
API-->>BDD : Data
BDD->>BDD : Render timeline
User->>BDD : Submit "Confirm Pull-Out"
BDD->>API : circulateBinder(id, {action : 'borrowed', actorName, department, dueDate, notes})
API->>S : POST /api/binders/ : id/circulate
S->>DB : UPDATE binders + INSERT circulation_logs
DB-->>S : Updated binder
S-->>API : Binder
API-->>BDD : Binder
BDD->>BDD : Reload detail & refresh parent
```

**Diagram sources**
- [BinderDetailDrawer.tsx:66-153](file://src/components/BinderDetailDrawer.tsx#L66-L153)
- [BinderDetailDrawer.tsx:295-468](file://src/components/BinderDetailDrawer.tsx#L295-L468)
- [api.ts:175-183](file://src/lib/api.ts#L175-L183)
- [server.ts:1085-1125](file://server.ts#L1085-L1125)
- [server.ts:1708-1807](file://server.ts#L1708-L1807)

**Section sources**
- [BinderDetailDrawer.tsx:1-671](file://src/components/BinderDetailDrawer.tsx#L1-L671)
- [api.ts:175-183](file://src/lib/api.ts#L175-L183)
- [server.ts:1085-1125](file://server.ts#L1085-L1125)

### API Layer
Responsibilities:
- Encapsulate HTTP requests with error handling
- Expose typed methods for binders, circulation, logs with search/sort parameters, audits, and reports
- Build query parameters for filters like status, categoryId, locationId, overdueOnly, sortBy, sortDir

Key circulation-related methods:
- circulateBinder: POST /api/binders/:id/circulate with action, actorName, department, dueDate, targetLocationId, notes
- getCirculationLogs: GET /api/circulation with optional action filter, search term, sortBy field, and sortDir direction
- getBinderById: GET /api/binders/:id returning binder and logs
- getBinders: GET /api/binders with search, status, category, location, cabinet, overdueOnly, sorting
- **Updated**: bulkCategory: POST /api/binders/bulk-category for bulk category reassignment with 'categorized' action logging

Error handling:
- Centralized request wrapper throws errors for non-ok responses
- Parses JSON safely and surfaces server error messages

**Section sources**
- [api.ts:17-30](file://src/lib/api.ts#L17-L30)
- [api.ts:161-183](file://src/lib/api.ts#L161-L183)
- [api.ts:274-289](file://src/lib/api.ts#L274-L289)
- [api.ts:409-420](file://src/lib/api.ts#L409-L420)
- [api.ts:349-352](file://src/lib/api.ts#L349-L352)

### Types and Utilities
Types:
- BinderStatus: available, borrowed, relocated, missing
- CirculationAction: indexed, pulled_out, borrowed, returned, relocated, audited, marked_missing, **updated**: categorized
- Binder: comprehensive binder model including status, borrower, due date, location info
- CirculationLog: movement event with actor, department, locations, due date, notes
- ReportsSummary: totals, byCategory, byCabinet, recentMovements

Utilities:
- formatShortDateTime: formats ISO strings into readable short datetime
- isBinderOverdue: checks if borrowed binder is past due date

**Section sources**
- [types.ts:1-104](file://src/types.ts#L1-L104)
- [types.ts:255-282](file://src/types.ts#L255-L282)
- [imageUtils.ts:438-456](file://src/lib/imageUtils.ts#L438-L456)

### Server-Side Circulation Logic
Endpoints:
- POST /api/binders/:id/circulate: Validates action, updates binder status/location/borrower/dueDate, inserts circulation_log
- GET /api/circulation: Returns recent movement logs with binder and location labels, optionally filtered by action, search term, and sorted by specified column with direction
- GET /api/binders/:id: Returns binder and its circulation timeline
- GET /api/binders/by-qr/:token: Lookup by QR token or binder code, includes logs
- GET /api/reports: Aggregates totals, category counts, cabinet capacity, and recent movements
- **Updated**: POST /api/binders/bulk-category: Bulk category reassignment with 'categorized' action logging

Validation and transactions:
- Action validation ensures only allowed actions are processed
- Transactions ensure binder updates and log insertions are atomic
- Due date normalization and borrower field clearing on return/relocate

Overdue calculation:
- Reports endpoint computes overdueCount using SQL condition on due_date < current date
- Frontend also computes overdue locally for immediate display

**Enhanced Search & Sort Support**:
- Search across multiple fields: binder_code, title, actor_name, department, notes, action
- Column-based sorting with SQL expressions from CIRCULATION_SORT_COLUMNS
- Direction control with ASC/DESC ordering
- Case-insensitive sorting with COLLATE NOCASE
- Pagination limited to 250 most recent entries

**Database Schema Update**:
- Migration 005-circulation-log-actions.ts adds 'categorized' to the CHECK constraint for circulation_logs.action
- Table rebuild required due to SQLite limitations with CHECK constraints
- Maintains backward compatibility with existing circulation log data

**Section sources**
- [server.ts:1708-1807](file://server.ts#L1708-L1807)
- [server.ts:2041-2112](file://server.ts#L2041-L2112)
- [server.ts:2027-2067](file://server.ts#L2027-L2067)
- [server.ts:1085-1125](file://server.ts#L1085-L1125)
- [server.ts:2309-2393](file://server.ts#L2309-L2393)
- [server.ts:2100-2159](file://server.ts#L2100-L2159)
- [005-circulation-log-actions.ts:1-38](file://migrations/005-circulation-log-actions.ts#L1-L38)

## Search and Sort Capabilities

### Client-Side Search and Sort System
The CirculationView implements a comprehensive search and sort system built on centralized utilities:

**Multi-Field Text Search**:
- Searches across multiple fields simultaneously using `matchesSearch()` function
- For active loans: searches title, binderCode, currentBorrower, borrowerDept, homeLocationLabel
- For movement ledger: searches binder code, title, actor name, department, notes, and action
- Case-insensitive substring matching with automatic trimming
- Real-time filtering as users type

**Column-Based Sorting**:
- Sortable columns defined in LOAN_SORT_OPTIONS for active loans and CIRCULATION_SORT_LIST for ledger
- Direction toggling with `flipSort()` maintaining default directions
- Numeric and string comparison with locale-aware sorting
- Empty values always sort last regardless of direction
- Preserves original row order for equal values

**State Management**:
- Separate sort states for loans (`loanSort`) and logs (`logSort`)
- Persistent sort preferences within session
- Automatic re-fetching when search or sort parameters change
- Request sequence validation to prevent race conditions

### Centralized Sorting System
The sorting system is built on shared modules for consistency:

**listQuery.ts**:
- `matchesSearch(query, ...fields)`: Performs multi-field text search
- `sortRows(rows, sortBy, sortDir, accessors)`: Handles complex sorting logic
- `flipSort(state, key, defaultDir)`: Manages sort direction toggling
- Type-safe sorting with generic accessors

**listSort.ts**:
- `CIRCULATION_SORT_COLUMNS`: Defines sortable columns with SQL expressions
- `BINDER_SORT_COLUMNS`: Defines binder-specific sortable columns
- Shared between client and server for consistent behavior
- Default directions configured per column

**ListControls.tsx**:
- `ListToolbar`: Unified search input with clear button and result counts
- `SortableTh`: Interactive table headers with visual sort indicators
- `SortSelect`: Dropdown for selecting sort columns with direction toggle
- Consistent styling and accessibility features

### Server-Side Search and Sort Implementation
The backend supports advanced querying with proper SQL injection protection:

**Search Implementation**:
- LIKE queries with proper escaping using `escapeLike()`
- Multiple field matching in single WHERE clause
- COALESCE for handling NULL values gracefully
- Parameterized queries preventing SQL injection

**Sorting Implementation**:
- Whitelist validation of sort keys against CIRCULATION_SORT_COLUMNS
- Dynamic ORDER BY generation from SQL expressions
- Case-insensitive collation with COLLATE NOCASE
- Multi-column sorting support

**Pagination**:
- LIMIT 250 to prevent large payloads
- Most recent entries prioritized with id DESC fallback
- Efficient database queries with JOIN optimization

```mermaid
flowchart TD
A["User Input"] --> B["Client Search/Sort State"]
B --> C["matchesSearch() / sortRows()"]
C --> D["UI Filtering & Sorting"]
B --> E["getCirculationLogs() with params"]
E --> F["Server API /api/circulation"]
F --> G["SQL WHERE + ORDER BY"]
G --> H["Database Query"]
H --> I["Filtered & Sorted Results"]
I --> J["Response to Client"]
J --> K["Updated UI Display"]
```

**Diagram sources**
- [listQuery.ts:17-24](file://src/lib/listQuery.ts#L17-L24)
- [listQuery.ts:48-72](file://src/lib/listQuery.ts#L48-L72)
- [listSort.ts:38-46](file://src/lib/listSort.ts#L38-L46)
- [server.ts:2041-2112](file://server.ts#L2041-L2112)

**Section sources**
- [CirculationView.tsx:24-54](file://src/components/CirculationView.tsx#L24-L54)
- [CirculationView.tsx:67-68](file://src/components/CirculationView.tsx#L67-L68)
- [CirculationView.tsx:120-136](file://src/components/CirculationView.tsx#L120-L136)
- [listQuery.ts:1-84](file://src/lib/listQuery.ts#L1-L84)
- [listSort.ts:1-51](file://src/lib/listSort.ts#L1-L51)
- [ListControls.tsx:1-752](file://src/components/ListControls.tsx#L1-L752)
- [server.ts:2041-2112](file://server.ts#L2041-L2112)

## Virtual Scrolling Implementation

### Dual Virtual Scrolling Architecture
The CirculationView now implements sophisticated virtual scrolling with separate controls for each major section:

**Active Loans Virtual Scrolling**:
- Initial display shows 50 loans (INITIAL_VISIBLE_ROWS constant)
- Progressive loading via "Show More Loans" button
- Independent state management with `visibleLoanCount`
- Automatically resets to initial count when loan data changes
- Optimizes rendering performance for large loan datasets

**Circulation History Virtual Scrolling**:
- Separate visible count control with `visibleLogCount` state
- Initial display shows 50 circulation events
- Progressive loading via "Show More Events" button
- Independent pagination from active loans
- Resets to initial count when circulation logs change

**Performance Benefits**:
- Reduced DOM manipulation for large datasets
- Lower memory footprint during initial load
- Improved scroll performance with fewer elements
- Progressive loading maintains user experience
- Independent pagination prevents cross-section interference

**Implementation Details**:
- `INITIAL_VISIBLE_ROWS = 50` constant for consistent chunk size
- `useMemo` hooks optimize computed slices: `activeLoans.slice(0, visibleLoanCount)` and `logs.slice(0, visibleLogCount)`
- `remainingLoans` and `remainingLogs` calculations determine when to show "Show More" buttons
- Effect hooks reset visible counts when underlying data changes
- Button handlers increment visible counts by INITIAL_VISIBLE_ROWS

```mermaid
flowchart TD
A["Component Mount"] --> B["Initialize visibleLoanCount = 50"]
A --> C["Initialize visibleLogCount = 50"]
B --> D["Render first 50 loans"]
C --> E["Render first 50 events"]
D --> F{"More loans available?"}
E --> G{"More events available?"}
F --> |Yes| H["Show 'Show More Loans' button"]
F --> |No| I["Hide button"]
G --> |Yes| J["Show 'Show More Events' button"]
G --> |No| K["Hide button"]
H --> L["onClick: setVisibleLoanCount(count + 50)"]
J --> M["onClick: setVisibleLogCount(count + 50)"]
L --> N["Re-render with expanded range"]
M --> O["Re-render with expanded range"]
N --> P["Calculate remaining loans"]
O --> Q["Calculate remaining events"]
P --> F
Q --> G
```

**Diagram sources**
- [CirculationView.tsx:51-73](file://src/components/CirculationView.tsx#L51-L73)
- [CirculationView.tsx:124-149](file://src/components/CirculationView.tsx#L124-L149)
- [CirculationView.tsx:291-303](file://src/components/CirculationView.tsx#L291-L303)
- [CirculationView.tsx:422-434](file://src/components/CirculationView.tsx#L422-L434)

**Section sources**
- [CirculationView.tsx:51-73](file://src/components/CirculationView.tsx#L51-L73)
- [CirculationView.tsx:124-149](file://src/components/CirculationView.tsx#L124-L149)
- [CirculationView.tsx:291-303](file://src/components/CirculationView.tsx#L291-L303)
- [CirculationView.tsx:422-434](file://src/components/CirculationView.tsx#L422-L434)

## Dependency Analysis
Component dependencies:
- CirculationView depends on api.getCirculationLogs, api.circulateBinder, types.CirculationLog, types.Binder, imageUtils.formatShortDateTime, imageUtils.isBinderOverdue, listQuery.matchesSearch, listQuery.sortRows, listQuery.flipSort, listSort.CIRCULATION_SORT_COLUMNS, ListControls.ListToolbar, ListControls.SortSelect, ListControls.SortableTh
- BinderDetailDrawer depends on api.getBinderById, api.circulateBinder, api.updateBinder, types.Binder, types.CirculationLog, imageUtils.formatShortDateTime
- api.ts depends on types for request/response shapes
- server.ts implements all endpoints consumed by api.ts with search and sort support
- **Updated**: Migration 005-circulation-log-actions.ts extends database schema to support 'categorized' action

Runtime coupling:
- UI components are decoupled from persistence via api.ts
- Backend enforces business rules and persists data atomically
- Search and sort logic is centralized in shared modules for consistency
- **Enhanced**: Virtual scrolling state is isolated within CirculationView, preventing unnecessary re-renders

Potential circular dependencies:
- None detected between modules; dependencies are unidirectional (UI -> api -> server)

External integrations:
- SQLite database for persistence with search and sort optimization
- Optional OCR engine integration not directly part of circulation but shares binder records

```mermaid
graph LR
CV["CirculationView.tsx"] --> API["api.ts"]
CV --> LISTQUERY["listQuery.ts"]
CV --> LISTSORT["listSort.ts"]
CV --> LISTCONTROLS["ListControls.tsx"]
BDD["BinderDetailDrawer.tsx"] --> API
API --> TYPES["types.ts"]
API --> SERVER["server.ts"]
CV --> UTILS["imageUtils.ts"]
BDD --> UTILS
LISTSORT --> SERVER
MIGRATION["005-circulation-log-actions.ts"] --> SERVER
```

**Diagram sources**
- [CirculationView.tsx:1-443](file://src/components/CirculationView.tsx#L1-L443)
- [BinderDetailDrawer.tsx:1-671](file://src/components/BinderDetailDrawer.tsx#L1-L671)
- [api.ts:1-462](file://src/lib/api.ts#L1-L462)
- [types.ts:1-282](file://src/types.ts#L1-L282)
- [imageUtils.ts:1-475](file://src/lib/imageUtils.ts#L1-L475)
- [listQuery.ts:1-84](file://src/lib/listQuery.ts#L1-L84)
- [listSort.ts:1-51](file://src/lib/listSort.ts#L1-L51)
- [ListControls.tsx:1-752](file://src/components/ListControls.tsx#L1-L752)
- [server.ts:1-2803](file://server.ts#L1-L2803)
- [005-circulation-log-actions.ts:1-38](file://migrations/005-circulation-log-actions.ts#L1-L38)

**Section sources**
- [CirculationView.tsx:1-443](file://src/components/CirculationView.tsx#L1-L443)
- [BinderDetailDrawer.tsx:1-671](file://src/components/BinderDetailDrawer.tsx#L1-L671)
- [api.ts:1-462](file://src/lib/api.ts#L1-L462)
- [types.ts:1-282](file://src/types.ts#L1-L282)
- [imageUtils.ts:1-475](file://src/lib/imageUtils.ts#L1-L475)
- [listQuery.ts:1-84](file://src/lib/listQuery.ts#L1-L84)
- [listSort.ts:1-51](file://src/lib/listSort.ts#L1-L51)
- [ListControls.tsx:1-752](file://src/components/ListControls.tsx#L1-L752)
- [server.ts:1-2803](file://server.ts#L1-L2803)
- [005-circulation-log-actions.ts:1-38](file://migrations/005-circulation-log-actions.ts#L1-L38)

## Performance Considerations
- Movement ledger limits results to 250 entries to avoid large payloads
- Overdue computation is performed both server-side (SQL) and client-side (date comparison) for responsiveness
- Transactional writes ensure consistency during circulation actions
- Filtering by action reduces network payload and improves UI performance
- **Enhanced Performance**: Client-side search and sort for immediate feedback; server-side search and sort for large datasets; debounced API calls with request sequence validation; efficient SQL queries with proper indexing and JOIN optimization
- Search and sort state management prevents unnecessary re-renders with useMemo and useCallback patterns
- **Updated**: Database migration optimizes circulation_logs table structure while maintaining backward compatibility
- **Dual Virtual Scrolling**: Separate visible count controls reduce DOM manipulation and improve rendering performance for large datasets
- **Progressive Loading**: Users can progressively load more data without overwhelming the browser with large initial payloads
- **Memory Optimization**: Only currently visible content is rendered, reducing memory footprint significantly

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- Invalid circulation action: Ensure action is one of pulled_out, borrowed, returned, relocated, marked_missing, **updated**: categorized
- Missing borrower name: Borrowing requires actorName; provide a valid name
- Target location required: Relocation requires a valid targetLocationId
- Network errors: Check server connectivity and response status; api.ts throws descriptive errors
- Overdue not showing: Verify dueDate is set and status is borrowed; frontend compares dueDate with current date
- **Search not working**: Verify search terms match expected fields; check case sensitivity; ensure proper field mapping in matchesSearch
- **Sort not working**: Confirm sort keys exist in CIRCULATION_SORT_COLUMNS; verify SQL expressions are correct; check server whitelist validation
- **Performance issues**: Monitor API response times; check for excessive re-renders; validate search query complexity
- **Categorized action not appearing**: Ensure migration 005-circulation-log-actions.ts has been applied; verify database schema supports 'categorized' action type
- **Virtual scrolling not working**: Check visibleLoanCount and visibleLogCount state initialization; verify INITIAL_VISIBLE_ROWS constant; ensure Show More buttons are properly wired
- **Progressive loading issues**: Verify useMemo hooks for computed slices; check effect hooks for data change detection; confirm button handlers increment counts correctly

Debugging steps:
- Inspect browser console for API errors and network requests
- Verify SQLite schema migrations have run
- Confirm circulation_logs entries are created after actions
- Use GET /api/circulation with various parameters to test search and sort functionality
- Check server logs for SQL query execution and performance metrics
- **Updated**: Verify bulk category reassignment endpoint returns 'categorized' action logs
- **Virtual Scrolling Debug**: Check React DevTools for component re-renders; monitor DOM node count; verify visible count state changes

**Section sources**
- [server.ts:1708-1807](file://server.ts#L1708-L1807)
- [server.ts:2041-2112](file://server.ts#L2041-L2112)
- [api.ts:17-30](file://src/lib/api.ts#L17-L30)
- [imageUtils.ts:438-456](file://src/lib/imageUtils.ts#L438-L456)
- [listQuery.ts:1-84](file://src/lib/listQuery.ts#L1-L84)
- [listSort.ts:1-51](file://src/lib/listSort.ts#L1-L51)
- [005-circulation-log-actions.ts:1-38](file://migrations/005-circulation-log-actions.ts#L1-L38)
- [CirculationView.tsx:51-73](file://src/components/CirculationView.tsx#L51-L73)

## Conclusion
The Circulation View provides a robust, user-friendly interface for managing binder circulation workflows with comprehensive search and sort capabilities. It supports check-in/check-out, due date tracking, borrower attribution, and a comprehensive audit trail. Integration with the binder registry ensures real-time status updates, while server-side validations and transactions maintain data integrity. The new search and sort system enables efficient data exploration through multi-field text search, column-based sorting with direction control, and centralized query logic shared between client and server. Reporting endpoints enable analytics on inventory, categories, cabinets, and recent movements. The addition of the 'categorized' action type supports bulk category reassignment operations, expanding the circulation workflow to include category management with full audit trail logging. **Enhanced Performance**: The implementation of dual virtual scrolling with separate visible count controls for both active loans and circulation history logs significantly improves performance when dealing with large datasets by only rendering currently visible content while maintaining progressive loading capabilities. Future enhancements could include pagination for logs, advanced notifications for overdue items, expanded reporting filters, additional search operators for more precise filtering, enhanced category management features, and optimized virtual scrolling with windowed rendering for even larger datasets.

[No sources needed since this section summarizes without analyzing specific files]