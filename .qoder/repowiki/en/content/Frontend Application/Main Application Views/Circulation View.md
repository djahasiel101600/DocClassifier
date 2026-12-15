# Circulation View

<cite>
**Referenced Files in This Document**
- [CirculationView.tsx](file://src/components/CirculationView.tsx)
- [BinderDetailDrawer.tsx](file://src/components/BinderDetailDrawer.tsx)
- [api.ts](file://src/lib/api.ts)
- [types.ts](file://src/types.ts)
- [imageUtils.ts](file://src/lib/imageUtils.ts)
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
The Circulation View provides a focused interface for managing the borrowing and return lifecycle of physical binders. It supports check-in/check-out operations, due date management, borrower tracking, an audit trail through circulation history logs, status updates, and reporting capabilities. The component integrates with a binder registry to reflect real-time status changes and exposes endpoints that power overdue detection, movement ledgers, and analytics.

## Project Structure
The Circulation View is implemented as a React component that:
- Displays currently borrowed or overdue binders
- Provides quick-return actions
- Shows a complete movement ledger filtered by action type
- Calls API methods to perform circulation actions and fetch logs
- Uses shared utilities for formatting dates and computing overdue status

```mermaid
graph TB
CV["CirculationView.tsx"] --> API["lib/api.ts"]
CV --> TYPES["types.ts"]
CV --> UTILS["lib/imageUtils.ts"]
API --> SERVER["server.ts"]
BDD["BinderDetailDrawer.tsx"] --> API
BDD --> TYPES
BDD --> UTILS
```

**Diagram sources**
- [CirculationView.tsx:1-233](file://src/components/CirculationView.tsx#L1-L233)
- [BinderDetailDrawer.tsx:1-671](file://src/components/BinderDetailDrawer.tsx#L1-L671)
- [api.ts:1-394](file://src/lib/api.ts#L1-L394)
- [types.ts:1-281](file://src/types.ts#L1-L281)
- [imageUtils.ts:1-475](file://src/lib/imageUtils.ts#L1-L475)
- [server.ts:1-2417](file://server.ts#L1-L2417)

**Section sources**
- [CirculationView.tsx:1-233](file://src/components/CirculationView.tsx#L1-L233)
- [BinderDetailDrawer.tsx:1-671](file://src/components/BinderDetailDrawer.tsx#L1-L671)
- [api.ts:1-394](file://src/lib/api.ts#L1-L394)
- [types.ts:1-281](file://src/types.ts#L1-L281)
- [imageUtils.ts:1-475](file://src/lib/imageUtils.ts#L1-L475)
- [server.ts:1-2417](file://server.ts#L1-L2417)

## Core Components
- CirculationView: Main UI for active loans, overdue list, and full movement ledger. Supports filtering logs by action and performing quick returns.
- BinderDetailDrawer: Detailed binder inspector with circulation operations (borrow, return, relocate, mark missing), metadata editing, and per-binder circulation timeline.
- api.ts: Client-side HTTP client exposing methods for binder queries, circulation actions, logs, audits, and reports.
- types.ts: Shared TypeScript interfaces for Binder, CirculationLog, ReportsSummary, and related models.
- imageUtils.ts: Utilities for date formatting, overdue computation, QR handling, and CSV export.
- server.ts: Express backend implementing binder CRUD, circulation actions, global circulation log, audits, and reports endpoints.

Key responsibilities:
- Borrowing workflow: capture borrower name, department, due date, notes; set status to borrowed; record movement log.
- Return workflow: clear borrower fields; set destination location; update status to available; record movement log.
- Overdue detection: compute based on current date vs due date for borrowed items.
- Audit trail: persist every circulation action with actor, department, locations, due date, and notes.
- Reporting: aggregate totals, category distribution, cabinet capacity, and recent movements.

**Section sources**
- [CirculationView.tsx:1-233](file://src/components/CirculationView.tsx#L1-L233)
- [BinderDetailDrawer.tsx:1-671](file://src/components/BinderDetailDrawer.tsx#L1-L671)
- [api.ts:1-394](file://src/lib/api.ts#L1-L394)
- [types.ts:1-281](file://src/types.ts#L1-L281)
- [imageUtils.ts:1-475](file://src/lib/imageUtils.ts#L1-L475)
- [server.ts:1-2417](file://server.ts#L1-L2417)

## Architecture Overview
The Circulation View follows a layered architecture:
- Presentation layer: React components render tables, forms, and timelines.
- Service layer: api.ts encapsulates HTTP calls and request/response mapping.
- Domain layer: types.ts defines data contracts used across UI and services.
- Persistence layer: server.ts uses SQLite via better-sqlql3 to store binders, locations, categories, circulation logs, audits, and reports.

```mermaid
sequenceDiagram
participant User as "User"
participant CV as "CirculationView.tsx"
participant API as "lib/api.ts"
participant S as "server.ts"
participant DB as "SQLite"
User->>CV : Open Circulation View
CV->>API : getCirculationLogs(actionFilter)
API->>S : GET /api/circulation?action=...
S->>DB : Query circulation_logs + binders + locations
DB-->>S : Rows
S-->>API : CirculationLog[]
API-->>CV : Logs
CV->>CV : Render Movement Ledger
User->>CV : Click "Return to Shelf"
CV->>API : circulateBinder(id, {action : 'returned', targetLocationId, notes})
API->>S : POST /api/binders/ : id/circulate
S->>DB : Update binders + INSERT circulation_logs
DB-->>S : Updated binder row
S-->>API : Binder
API-->>CV : Binder
CV->>CV : Refresh binders/logs
```

**Diagram sources**
- [CirculationView.tsx:36-64](file://src/components/CirculationView.tsx#L36-L64)
- [api.ts:274-289](file://src/lib/api.ts#L274-L289)
- [server.ts:1708-1807](file://server.ts#L1708-L1807)
- [server.ts:2027-2067](file://server.ts#L2027-L2067)

## Detailed Component Analysis

### CirculationView Component
Responsibilities:
- Compute borrowed and overdue binders from props
- Load circulation logs filtered by action
- Provide quick-return action for borrowed binders
- Render two main sections:
  - Active borrowed/overdue table with borrower, department, home shelf, due date, and action
  - Complete movement ledger with timestamp, binder, action, handler/borrower, movement, and notes

Data flow:
- useEffect triggers loadLogs when mode, actionFilter, or binders change
- handleQuickReturn calls api.circulateBinder with action 'returned' and targetLocationId from binder.homeLocationId
- After successful return, onRefresh is called to refresh parent state

Overdue logic:
- isBinderOverdue compares current date with dueDate for borrowed binders

Movement ledger:
- Filters logs by action using getCirculationLogs
- Displays formatted timestamps and human-readable movement labels

Error handling:
- Loading states for logs
- Empty states for no logs or no active loans

```mermaid
flowchart TD
Start(["Open Circulation View"]) --> ModeCheck{"Mode == 'circulation'?"}
ModeCheck --> |Yes| LoadLogs["Load circulation logs<br/>getCirculationLogs(actionFilter)"]
ModeCheck --> |No| SkipLogs["Skip logs loading"]
LoadLogs --> RenderLedger["Render Movement Ledger"]
SkipLogs --> RenderLedger
RenderLedger --> UserAction{"User clicks 'Return to Shelf'"}
UserAction --> |Yes| QuickReturn["api.circulateBinder(id, {action:'returned', targetLocationId, notes})"]
QuickReturn --> Refresh["onRefresh()"]
Refresh --> End(["Updated UI"])
UserAction --> |No| End
```

**Diagram sources**
- [CirculationView.tsx:26-66](file://src/components/CirculationView.tsx#L26-L66)
- [CirculationView.tsx:148-229](file://src/components/CirculationView.tsx#L148-L229)

**Section sources**
- [CirculationView.tsx:1-233](file://src/components/CirculationView.tsx#L1-L233)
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
- Expose typed methods for binders, circulation, logs, audits, and reports
- Build query parameters for filters like status, categoryId, locationId, overdueOnly, sortBy, sortDir

Key circulation-related methods:
- circulateBinder: POST /api/binders/:id/circulate with action, actorName, department, dueDate, targetLocationId, notes
- getCirculationLogs: GET /api/circulation with optional action filter
- getBinderById: GET /api/binders/:id returning binder and logs
- getBinders: GET /api/binders with search, status, category, location, cabinet, overdueOnly, sorting

Error handling:
- Centralized request wrapper throws errors for non-ok responses
- Parses JSON safely and surfaces server error messages

**Section sources**
- [api.ts:17-30](file://src/lib/api.ts#L17-L30)
- [api.ts:161-183](file://src/lib/api.ts#L161-L183)
- [api.ts:274-289](file://src/lib/api.ts#L274-L289)
- [api.ts:349-352](file://src/lib/api.ts#L349-L352)

### Types and Utilities
Types:
- BinderStatus: available, borrowed, relocated, missing
- CirculationAction: indexed, pulled_out, borrowed, returned, relocated, audited, marked_missing
- Binder: comprehensive binder model including status, borrower, due date, location info
- CirculationLog: movement event with actor, department, locations, due date, notes
- ReportsSummary: totals, byCategory, byCabinet, recentMovements

Utilities:
- formatShortDateTime: formats ISO strings into readable short datetime
- isBinderOverdue: checks if borrowed binder is past due date

**Section sources**
- [types.ts:1-104](file://src/types.ts#L1-L104)
- [types.ts:255-281](file://src/types.ts#L255-L281)
- [imageUtils.ts:438-456](file://src/lib/imageUtils.ts#L438-L456)

### Server-Side Circulation Logic
Endpoints:
- POST /api/binders/:id/circulate: Validates action, updates binder status/location/borrower/dueDate, inserts circulation_log
- GET /api/circulation: Returns recent movement logs with binder and location labels, optionally filtered by action
- GET /api/binders/:id: Returns binder and its circulation timeline
- GET /api/binders/by-qr/:token: Lookup by QR token or binder code, includes logs
- GET /api/reports: Aggregates totals, category counts, cabinet capacity, and recent movements

Validation and transactions:
- Action validation ensures only allowed actions are processed
- Transactions ensure binder updates and log insertions are atomic
- Due date normalization and borrower field clearing on return/relocate

Overdue calculation:
- Reports endpoint computes overdueCount using SQL condition on due_date < current date
- Frontend also computes overdue locally for immediate display

**Section sources**
- [server.ts:1708-1807](file://server.ts#L1708-L1807)
- [server.ts:2027-2067](file://server.ts#L2027-L2067)
- [server.ts:1085-1125](file://server.ts#L1085-L1125)
- [server.ts:2309-2393](file://server.ts#L2309-L2393)

## Dependency Analysis
Component dependencies:
- CirculationView depends on api.getCirculationLogs, api.circulateBinder, types.CirculationLog, types.Binder, imageUtils.formatShortDateTime, imageUtils.isBinderOverdue
- BinderDetailDrawer depends on api.getBinderById, api.circulateBinder, api.updateBinder, types.Binder, types.CirculationLog, imageUtils.formatShortDateTime
- api.ts depends on types for request/response shapes
- server.ts implements all endpoints consumed by api.ts

Runtime coupling:
- UI components are decoupled from persistence via api.ts
- Backend enforces business rules and persists data atomically

Potential circular dependencies:
- None detected between modules; dependencies are unidirectional (UI -> api -> server)

External integrations:
- SQLite database for persistence
- Optional OCR engine integration not directly part of circulation but shares binder records

```mermaid
graph LR
CV["CirculationView.tsx"] --> API["api.ts"]
BDD["BinderDetailDrawer.tsx"] --> API
API --> TYPES["types.ts"]
API --> SERVER["server.ts"]
CV --> UTILS["imageUtils.ts"]
BDD --> UTILS
```

**Diagram sources**
- [CirculationView.tsx:1-233](file://src/components/CirculationView.tsx#L1-L233)
- [BinderDetailDrawer.tsx:1-671](file://src/components/BinderDetailDrawer.tsx#L1-L671)
- [api.ts:1-394](file://src/lib/api.ts#L1-L394)
- [types.ts:1-281](file://src/types.ts#L1-L281)
- [imageUtils.ts:1-475](file://src/lib/imageUtils.ts#L1-L475)
- [server.ts:1-2417](file://server.ts#L1-L2417)

**Section sources**
- [CirculationView.tsx:1-233](file://src/components/CirculationView.tsx#L1-L233)
- [BinderDetailDrawer.tsx:1-671](file://src/components/BinderDetailDrawer.tsx#L1-L671)
- [api.ts:1-394](file://src/lib/api.ts#L1-L394)
- [types.ts:1-281](file://src/types.ts#L1-L281)
- [imageUtils.ts:1-475](file://src/lib/imageUtils.ts#L1-L475)
- [server.ts:1-2417](file://server.ts#L1-L2417)

## Performance Considerations
- Movement ledger limits results to 250 entries to avoid large payloads
- Overdue computation is performed both server-side (SQL) and client-side (date comparison) for responsiveness
- Transactional writes ensure consistency during circulation actions
- Filtering by action reduces network payload and improves UI performance
- Debouncing or pagination could be added if movement logs grow significantly

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- Invalid circulation action: Ensure action is one of pulled_out, borrowed, returned, relocated, marked_missing
- Missing borrower name: Borrowing requires actorName; provide a valid name
- Target location required: Relocation requires a valid targetLocationId
- Network errors: Check server connectivity and response status; api.ts throws descriptive errors
- Overdue not showing: Verify dueDate is set and status is borrowed; frontend compares dueDate with current date

Debugging steps:
- Inspect browser console for API errors
- Verify SQLite schema migrations have run
- Confirm circulation_logs entries are created after actions
- Use GET /api/circulation to validate log entries

**Section sources**
- [server.ts:1708-1807](file://server.ts#L1708-L1807)
- [api.ts:17-30](file://src/lib/api.ts#L17-L30)
- [imageUtils.ts:438-456](file://src/lib/imageUtils.ts#L438-L456)

## Conclusion
The Circulation View provides a robust, user-friendly interface for managing binder circulation workflows. It supports check-in/check-out, due date tracking, borrower attribution, and a comprehensive audit trail. Integration with the binder registry ensures real-time status updates, while server-side validations and transactions maintain data integrity. Reporting endpoints enable analytics on inventory, categories, cabinets, and recent movements. Future enhancements could include pagination for logs, advanced notifications for overdue items, and expanded reporting filters.

[No sources needed since this section summarizes without analyzing specific files]