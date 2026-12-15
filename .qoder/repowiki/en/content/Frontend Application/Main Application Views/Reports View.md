# Reports View

<cite>
**Referenced Files in This Document**
- [ReportsView.tsx](file://src/components/ReportsView.tsx)
- [api.ts](file://src/lib/api.ts)
- [types.ts](file://src/types.ts)
- [server.ts](file://server.ts)
- [001-initial-schema.ts](file://migrations/001-initial-schema.ts)
- [003-engine-runs.ts](file://migrations/003-engine-runs.ts)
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
The Reports View provides a consolidated dashboard for inventory and circulation insights. It displays key performance indicators, category distribution, cabinet capacity utilization, and recent circulation activity. The view fetches aggregated data from the backend API and renders it using simple bar charts and lists.

This document explains:
- Report types surfaced by the view (inventory totals, category breakdown, cabinet capacity, recent movements)
- Data aggregation methods used on the server
- Visualization components used in the UI
- Filtering and date range capabilities (current scope)
- Export functionality (current scope)
- Underlying data queries and performance optimization strategies

## Project Structure
The Reports View is implemented as a React component that calls a single API endpoint to retrieve all report data. The server aggregates data from SQLite tables and returns a structured summary.

```mermaid
graph TB
subgraph "Frontend"
RV["ReportsView.tsx"]
API["lib/api.ts<br/>getReports()"]
end
subgraph "Backend"
SRV["server.ts<br/>GET /api/reports"]
DB["SQLite<br/>binders, locations, categories,<br/>circulation_logs"]
end
RV --> API
API --> SRV
SRV --> DB
```

**Diagram sources**
- [ReportsView.tsx:1-156](file://src/components/ReportsView.tsx#L1-L156)
- [api.ts:390-393](file://src/lib/api.ts#L390-L393)
- [server.ts:2310-2393](file://server.ts#L2310-L2393)

**Section sources**
- [ReportsView.tsx:1-156](file://src/components/ReportsView.tsx#L1-L156)
- [api.ts:390-393](file://src/lib/api.ts#L390-L393)
- [server.ts:2310-2393](file://server.ts#L2310-L2393)

## Core Components
- ReportsView: React component that loads and renders the report summary.
- api.getReports(): Client-side wrapper that calls the backend reports endpoint.
- Server GET /api/reports: Aggregates totals, category counts, cabinet capacity, and recent circulation logs.
- Types: TypeScript interfaces defining the shape of the report payload.

Key responsibilities:
- Fetching the report payload once on mount
- Rendering KPI cards, category bars, cabinet capacity bars, and recent movement list
- Formatting timestamps for display

**Section sources**
- [ReportsView.tsx:1-156](file://src/components/ReportsView.tsx#L1-L156)
- [api.ts:390-393](file://src/lib/api.ts#L390-L393)
- [types.ts:255-280](file://src/types.ts#L255-L280)

## Architecture Overview
The Reports View follows a simple client-server architecture with a single aggregation endpoint.

```mermaid
sequenceDiagram
participant UI as "ReportsView.tsx"
participant CL as "api.ts"
participant BE as "server.ts"
participant DB as "SQLite"
UI->>CL : getReports()
CL->>BE : GET /api/reports
BE->>DB : Query totals, categories, cabinets, recent logs
DB-->>BE : Rows
BE-->>CL : ReportsSummary JSON
CL-->>UI : ReportsSummary
UI->>UI : Render KPIs, bars, list
```

**Diagram sources**
- [ReportsView.tsx:11-16](file://src/components/ReportsView.tsx#L11-L16)
- [api.ts:390-393](file://src/lib/api.ts#L390-L393)
- [server.ts:2310-2393](file://server.ts#L2310-L2393)

## Detailed Component Analysis

### ReportsView Component
Responsibilities:
- Load report data on mount via api.getReports()
- Show loading state while fetching
- Render KPI strip (total binders, available, borrowed, missing)
- Render category distribution bars
- Render cabinet storage capacity bars
- Render recent circulation activity list

Data usage:
- Uses totals, byCategory, byCabinet, recentMovements from ReportsSummary
- Computes width percentages for category bars
- Formats timestamps using a utility function

Error handling:
- Loading state prevents rendering before data arrives
- If no report data is returned, the component returns null

Export functionality:
- Not implemented in this component; export buttons exist elsewhere in the application (e.g., binder registry).

Filtering and date ranges:
- No filtering or date range selection is present in this component.

Visualization:
- Category distribution uses horizontal progress bars
- Cabinet capacity uses horizontal progress bars with threshold coloring
- Recent movements use a list with formatted timestamps

```mermaid
flowchart TD
Start(["Component Mount"]) --> Fetch["Call api.getReports()"]
Fetch --> Loading{"Loading?"}
Loading --> |Yes| ShowLoading["Show loading message"]
Loading --> |No| Render["Render KPIs, Category Bars, Cabinet Bars, Recent Movements"]
Render --> End(["Idle"])
```

**Diagram sources**
- [ReportsView.tsx:11-26](file://src/components/ReportsView.tsx#L11-L26)
- [ReportsView.tsx:31-155](file://src/components/ReportsView.tsx#L31-L155)

**Section sources**
- [ReportsView.tsx:1-156](file://src/components/ReportsView.tsx#L1-L156)

### API Wrapper
- Provides getReports() which calls GET /api/reports and returns ReportsSummary.
- Centralizes request headers and error handling for all API calls.

**Section sources**
- [api.ts:17-30](file://src/lib/api.ts#L17-L30)
- [api.ts:390-393](file://src/lib/api.ts#L390-L393)

### Server Endpoint: GET /api/reports
Aggregation logic:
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
- api.getReports() depends on:
  - request helper for HTTP calls and error handling
- Server endpoint depends on:
  - SQLite database connections and prepared statements
  - Migrated schema tables and indexes

```mermaid
graph LR
RV["ReportsView.tsx"] --> AP["api.ts"]
AP --> SV["server.ts"]
SV --> DB["SQLite Tables"]
RV --> TY["types.ts"]
```

**Diagram sources**
- [ReportsView.tsx:1-156](file://src/components/ReportsView.tsx#L1-L156)
- [api.ts:390-393](file://src/lib/api.ts#L390-L393)
- [server.ts:2310-2393](file://server.ts#L2310-L2393)
- [types.ts:255-280](file://src/types.ts#L255-L280)

**Section sources**
- [ReportsView.tsx:1-156](file://src/components/ReportsView.tsx#L1-L156)
- [api.ts:390-393](file://src/lib/api.ts#L390-L393)
- [server.ts:2310-2393](file://server.ts#L2310-L2393)
- [types.ts:255-280](file://src/types.ts#L255-L280)

## Performance Considerations
- Single endpoint design reduces network round-trips for the report page.
- Server-side aggregation leverages SQLite indexes to minimize query cost:
  - Status/category/location filters benefit from dedicated indexes.
  - Recent movements limit results to 15 rows to keep payloads small.
- Overdue calculation uses date functions directly in SQL to avoid client-side processing.
- Capacity calculations are computed in SQL to avoid repeated client-side math.

Optimization opportunities:
- Add pagination or time-bounded filters for recent movements if growth warrants it.
- Cache frequently accessed aggregations if read-heavy workloads emerge.
- Consider materialized views for complex aggregations if dataset grows significantly.

[No sources needed since this section provides general guidance]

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

**Section sources**
- [server.ts:2310-2393](file://server.ts#L2310-L2393)
- [001-initial-schema.ts:94-100](file://migrations/001-initial-schema.ts#L94-L100)

## Conclusion
The Reports View offers a concise inventory and circulation dashboard powered by a single aggregation endpoint. It presents key metrics, category distributions, cabinet capacity, and recent activity without requiring client-side filtering or export features at this layer. The backend efficiently computes aggregates using indexed SQLite queries, ensuring responsive performance for typical library operations. Future enhancements can include filtering, date ranges, and export options as needs evolve.

[No sources needed since this section summarizes without analyzing specific files]