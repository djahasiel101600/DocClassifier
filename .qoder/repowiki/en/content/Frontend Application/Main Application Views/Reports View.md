# Reports View

<cite>
**Referenced Files in This Document**
- [ReportsView.tsx](file://src/components/ReportsView.tsx)
- [ListControls.tsx](file://src/components/ListControls.tsx)
- [listQuery.ts](file://src/lib/listQuery.ts)
- [api.ts](file://src/lib/api.ts)
- [types.ts](file://src/types.ts)
- [server.ts](file://server.ts)
- [001-initial-schema.ts](file://migrations/001-initial-schema.ts)
- [003-engine-runs.ts](file://migrations/003-engine-runs.ts)
</cite>

## Update Summary
**Changes Made**
- Added consistent filtering and sorting interfaces using the new ListControls components
- Integrated search functionality for recent circulation activity with ListToolbar
- Added sortable columns for category distribution, cabinet capacity, and movement history
- Enhanced user experience with standardized sort controls and search filters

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
The Reports View provides a consolidated dashboard for inventory and circulation insights with enhanced filtering and sorting capabilities. It displays key performance indicators, category distribution, cabinet capacity utilization, and recent circulation activity. The view now features consistent filtering and sorting interfaces through the new ListControls components, providing users with powerful data exploration tools.

This document explains:
- Report types surfaced by the view (inventory totals, category breakdown, cabinet capacity, recent movements)
- Data aggregation methods used on the server
- Visualization components used in the UI
- **Enhanced** filtering and date range capabilities with ListControls integration
- Export functionality (current scope)
- Underlying data queries and performance optimization strategies

## Project Structure
The Reports View is implemented as a React component that calls a single API endpoint to retrieve all report data, now enhanced with client-side filtering and sorting capabilities through reusable ListControls components.

```mermaid
graph TB
subgraph "Frontend"
RV["ReportsView.tsx"]
LC["ListControls.tsx<br/>ListToolbar, SortSelect"]
LQ["listQuery.ts<br/>sortRows, matchesSearch"]
API["lib/api.ts<br/>getReports()"]
end
subgraph "Backend"
SRV["server.ts<br/>GET /api/reports"]
DB["SQLite<br/>binders, locations, categories,<br/>circulation_logs"]
end
RV --> API
RV --> LC
RV --> LQ
API --> SRV
SRV --> DB
```

**Diagram sources**
- [ReportsView.tsx:1-290](file://src/components/ReportsView.tsx#L1-L290)
- [ListControls.tsx:1-200](file://src/components/ListControls.tsx#L1-L200)
- [listQuery.ts:1-84](file://src/lib/listQuery.ts#L1-L84)
- [api.ts:390-393](file://src/lib/api.ts#L390-L393)
- [server.ts:2310-2393](file://server.ts#L2310-L2393)

**Section sources**
- [ReportsView.tsx:1-290](file://src/components/ReportsView.tsx#L1-L290)
- [ListControls.tsx:1-200](file://src/components/ListControls.tsx#L1-L200)
- [listQuery.ts:1-84](file://src/lib/listQuery.ts#L1-L84)
- [api.ts:390-393](file://src/lib/api.ts#L390-L393)
- [server.ts:2310-2393](file://server.ts#L2310-L2393)

## Core Components
- **ReportsView**: Enhanced React component that loads, filters, sorts, and renders the report summary with consistent UI patterns
- **ListControls**: Reusable components including `ListToolbar` for search/filtering and `SortSelect` for column sorting
- **listQuery utilities**: Shared functions for sorting (`sortRows`, `flipSort`) and searching (`matchesSearch`)
- api.getReports(): Client-side wrapper that calls the backend reports endpoint
- Server GET /api/reports: Aggregates totals, category counts, cabinet capacity, and recent circulation logs
- Types: TypeScript interfaces defining the shape of the report payload

Key responsibilities:
- Fetching the report payload once on mount
- **New**: Client-side filtering and sorting of category distributions, cabinet capacities, and recent movements
- Rendering KPI cards, category bars, cabinet capacity bars, and recent movement list
- Formatting timestamps for display
- **New**: Consistent user interface patterns across all data views

**Section sources**
- [ReportsView.tsx:1-290](file://src/components/ReportsView.tsx#L1-L290)
- [ListControls.tsx:1-200](file://src/components/ListControls.tsx#L1-L200)
- [listQuery.ts:1-84](file://src/lib/listQuery.ts#L1-L84)
- [api.ts:390-393](file://src/lib/api.ts#L390-L393)
- [types.ts:255-280](file://src/types.ts#L255-L280)

## Architecture Overview
The Reports View follows an enhanced client-server architecture with a single aggregation endpoint, now featuring sophisticated client-side filtering and sorting capabilities.

```mermaid
sequenceDiagram
participant UI as "ReportsView.tsx"
participant LC as "ListControls.tsx"
participant LQ as "listQuery.ts"
participant CL as "api.ts"
participant BE as "server.ts"
participant DB as "SQLite"
UI->>CL : getReports()
CL->>BE : GET /api/reports
BE->>DB : Query totals, categories, cabinets, recent logs
DB-->>BE : Rows
BE-->>CL : ReportsSummary JSON
CL-->>UI : ReportsSummary
UI->>LQ : sortRows(), matchesSearch()
UI->>LC : Render ListToolbar, SortSelect
UI->>UI : Apply filters & sorting locally
```

**Diagram sources**
- [ReportsView.tsx:11-26](file://src/components/ReportsView.tsx#L11-L26)
- [ListControls.tsx:17-68](file://src/components/ListControls.tsx#L17-L68)
- [listQuery.ts:48-83](file://src/lib/listQuery.ts#L48-L83)
- [api.ts:390-393](file://src/lib/api.ts#L390-L393)
- [server.ts:2310-2393](file://server.ts#L2310-L2393)

## Detailed Component Analysis

### ReportsView Component
Responsibilities:
- Load report data on mount via api.getReports()
- Show loading state while fetching
- **New**: Manage local filter and sort states for different data sections
- Render KPI strip (total binders, available, borrowed, missing)
- **New**: Render sortable category distribution bars with consistent UI
- **New**: Render sortable cabinet storage capacity bars with threshold coloring
- **New**: Render searchable and sortable recent circulation activity list

Data usage:
- Uses totals, byCategory, byCabinet, recentMovements from ReportsSummary
- **New**: Applies client-side sorting using sortRows utility
- **New**: Implements client-side filtering using matchesSearch utility
- Formats timestamps using a utility function

Error handling:
- Loading state prevents rendering before data arrives
- If no report data is returned, the component returns null

Export functionality:
- Not implemented in this component; export buttons exist elsewhere in the application (e.g., binder registry).

Filtering and date ranges:
- **Enhanced**: Now includes comprehensive search functionality for recent movements
- **Enhanced**: Provides consistent sorting interfaces across all data sections
- **New**: Uses ListToolbar component for unified search experience
- **New**: Implements SortSelect components for consistent sorting behavior

Visualization:
- Category distribution uses horizontal progress bars with **new** sorting controls
- Cabinet capacity uses horizontal progress bars with threshold coloring and **new** sorting controls
- Recent movements use a list with formatted timestamps, **new** search bar, and **new** sorting controls

```mermaid
flowchart TD
Start(["Component Mount"]) --> Fetch["Call api.getReports()"]
Fetch --> Loading{"Loading?"}
Loading --> |Yes| ShowLoading["Show loading message"]
Loading --> |No| Render["Render KPIs, Sortable Category Bars, Sortable Cabinet Bars, Searchable Movements"]
Render --> Filter["Apply Client-Side Filters"]
Filter --> Sort["Apply Client-Side Sorting"]
Sort --> Display["Display Filtered & Sorted Results"]
Display --> End(["Idle"])
```

**Diagram sources**
- [ReportsView.tsx:11-26](file://src/components/ReportsView.tsx#L11-L26)
- [ReportsView.tsx:31-290](file://src/components/ReportsView.tsx#L31-L290)

**Section sources**
- [ReportsView.tsx:1-290](file://src/components/ReportsView.tsx#L1-L290)

### ListControls Integration
The Reports View now leverages the shared ListControls components for consistent user experience:

- **ListToolbar**: Provides search input with clear button, result count display, and filter clearing functionality
- **SortSelect**: Offers dropdown-based column selection with ascending/descending toggle
- **Consistent styling**: All controls follow the same visual design language across the application

Key features:
- Search input with placeholder text and clear button
- Result count display showing filtered vs total records
- Sort dropdown with configurable options and direction toggle
- Responsive layout that adapts to different screen sizes

**Section sources**
- [ListControls.tsx:17-68](file://src/components/ListControls.tsx#L17-L68)
- [ListControls.tsx:125-161](file://src/components/ListControls.tsx#L125-L161)

### Sorting and Filtering Utilities
The component uses shared utilities from listQuery.ts for consistent behavior:

- **sortRows**: Generic sorting function that handles numeric and string comparisons
- **matchesSearch**: Case-insensitive search across multiple fields
- **flipSort**: Smart sort direction toggling with default directions per column

Sorting configuration:
- Categories: Sort by count (desc), name (asc), or code prefix (asc)
- Cabinets: Sort by binderCount (desc), capacity (desc), or cabinet name (asc)
- Movements: Sort by timestamp (desc), action, binder ID, title, or actor name (all asc by default)

**Section sources**
- [listQuery.ts:48-83](file://src/lib/listQuery.ts#L48-L83)
- [ReportsView.tsx:9-47](file://src/components/ReportsView.tsx#L9-L47)

### API Wrapper
- Provides getReports() which calls GET /api/reports and returns ReportsSummary.
- Centralizes request headers and error handling for all API calls.

**Section sources**
- [api.ts:17-30](file://src/lib/api.ts#L17-L30)
- [api.ts:390-393](file://src/lib/api.ts#L390-L393)

### Server Endpoint: GET /api/reports
Aggregation logic remains unchanged but now serves as the foundation for enhanced client-side interactions:
- Totals: Count total binders and status-based counts (available, borrowed, relocated, missing), plus overdue count based on due_date comparison.
- Location and category counts: Separate COUNT queries for locations and categories.
- By category: LEFT JOIN categories to binders, group by category, order by count descending then code prefix ascending.
- By cabinet: Group by zone and cabinet, compute binderCount, capacity (sum of location capacities per cabinet/zone), shelfCount.
- Recent movements: Join circulation_logs with binders and locations to show last 15 movements with actor, department, due date, notes, and location labels.

Response mapping:
- Normalizes numeric fields to numbers
- Maps circulation log rows into CirculationLog-like objects with additional binder and location label fields

```mermaid
flowchart TD
A["GET /api/reports"] --> B["Query totals from binders"]
A --> C["COUNT locations and categories"]
A --> D["Group binders by category"]
A --> E["Group locations by zone/cabinet with capacity"]
A --> F["Recent circulation_logs join binders + locations"]
B --> G["Build totals object"]
C --> G
D --> H["byCategory array"]
E --> I["byCabinet array"]
F --> J["recentMovements array"]
G --> K["Return {totals, byCategory, byCabinet, recentMovements}"]
H --> K
I --> K
J --> K
```

**Diagram sources**
- [server.ts:2310-2393](file://server.ts#L2310-L2393)

**Section sources**
- [server.ts:2310-2393](file://server.ts#L2310-L2393)

### Data Models and Types
- ReportsSummary defines the structure of the report payload including totals, byCategory, byCabinet, and recentMovements.
- CirculationLog defines the shape of each movement entry.

These types ensure consistent contracts between frontend and backend.

**Section sources**
- [types.ts:255-280](file://src/types.ts#L255-L280)

### Database Schema and Indexes
Relevant tables:
- binders: Stores binder metadata, status, borrower info, due dates, and location references.
- locations: Stores physical storage layout (zone, cabinet, shelf, capacity).
- categories: Stores document categories with code prefixes and keywords.
- circulation_logs: Tracks lifecycle actions (indexed, pulled_out, borrowed, returned, relocated, audited, marked_missing).

Indexes:
- idx_binders_status, idx_binders_category, idx_binders_location optimize status/category/location queries.
- idx_circulation_binder optimizes joins on binder_id.

These indexes support efficient aggregation for the reports endpoint.

**Section sources**
- [001-initial-schema.ts:5-100](file://migrations/001-initial-schema.ts#L5-L100)

## Dependency Analysis
- ReportsView depends on:
  - api.getReports() for data retrieval
  - formatShortDateTime utility for timestamp formatting
  - ReportsSummary type for payload shape
  - **New**: ListControls components for consistent UI patterns
  - **New**: listQuery utilities for sorting and filtering
- ListControls depends on:
  - SortDir type from listQuery
  - Lucide icons for visual feedback
- listQuery utilities provide:
  - sortRows for generic array sorting
  - matchesSearch for field-based searching
  - flipSort for intelligent sort direction management
- api.getReports() depends on:
  - request helper for HTTP calls and error handling
- Server endpoint depends on:
  - SQLite database connections and prepared statements
  - Migrated schema tables and indexes

```mermaid
graph LR
RV["ReportsView.tsx"] --> AP["api.ts"]
RV --> LC["ListControls.tsx"]
RV --> LQ["listQuery.ts"]
AP --> SV["server.ts"]
SV --> DB["SQLite Tables"]
RV --> TY["types.ts"]
LC --> LQ
```

**Diagram sources**
- [ReportsView.tsx:1-290](file://src/components/ReportsView.tsx#L1-L290)
- [ListControls.tsx:1-200](file://src/components/ListControls.tsx#L1-L200)
- [listQuery.ts:1-84](file://src/lib/listQuery.ts#L1-L84)
- [api.ts:390-393](file://src/lib/api.ts#L390-L393)
- [server.ts:2310-2393](file://server.ts#L2310-L2393)
- [types.ts:255-280](file://src/types.ts#L255-L280)

**Section sources**
- [ReportsView.tsx:1-290](file://src/components/ReportsView.tsx#L1-L290)
- [ListControls.tsx:1-200](file://src/components/ListControls.tsx#L1-L200)
- [listQuery.ts:1-84](file://src/lib/listQuery.ts#L1-L84)
- [api.ts:390-393](file://src/lib/api.ts#L390-L393)
- [server.ts:2310-2393](file://server.ts#L2310-L2393)
- [types.ts:255-280](file://src/types.ts#L255-L280)

## Performance Considerations
- Single endpoint design reduces network round-trips for the report page.
- **Enhanced**: Client-side filtering and sorting eliminates additional server requests for data manipulation.
- Server-side aggregation leverages SQLite indexes to minimize query cost:
  - Status/category/location filters benefit from dedicated indexes.
  - Recent movements limit results to 15 rows to keep payloads small.
- Overdue calculation uses date functions directly in SQL to avoid client-side processing.
- Capacity calculations are computed in SQL to avoid repeated client-side math.
- **New**: Efficient client-side operations using optimized sorting and filtering algorithms.

Optimization opportunities:
- Add pagination or time-bounded filters for recent movements if growth warrants it.
- Cache frequently accessed aggregations if read-heavy workloads emerge.
- Consider materialized views for complex aggregations if dataset grows significantly.
- **New**: Debounce search input for large datasets to prevent excessive re-renders.

## Troubleshooting Guide
Common issues and resolutions:
- Loading indefinitely:
  - Ensure the backend server is running and /api/reports responds successfully.
  - Check network requests for errors in the browser console.
- Empty or partial data:
  - Verify database tables (binders, locations, categories, circulation_logs) have data.
  - Confirm indexes exist to support aggregation queries.
- Incorrect overdue counts:
  - Validate due_date values and timezone assumptions in SQL date comparisons.
- **New**: Sorting not working:
  - Verify sort accessors are properly defined for each data section.
  - Check that sort state is correctly managed with useState hooks.
- **New**: Search not filtering results:
  - Ensure matchesSearch utility is called with correct field parameters.
  - Verify that search query is being passed to the filtering logic.

**Section sources**
- [server.ts:2310-2393](file://server.ts#L2310-L2393)
- [001-initial-schema.ts:94-100](file://migrations/001-initial-schema.ts#L94-L100)
- [listQuery.ts:17-24](file://src/lib/listQuery.ts#L17-L24)

## Conclusion
The Reports View offers a comprehensive inventory and circulation dashboard powered by a single aggregation endpoint, now enhanced with consistent filtering and sorting interfaces. It presents key metrics, category distributions, cabinet capacity, and recent activity with powerful client-side data manipulation capabilities. The backend efficiently computes aggregates using indexed SQLite queries, ensuring responsive performance for typical library operations. The integration of ListControls components provides a unified user experience across all data views, making it easier for users to explore and analyze their inventory data. Future enhancements can include advanced filtering options, date ranges, and export options as needs evolve.