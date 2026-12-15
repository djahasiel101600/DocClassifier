# State Management and Data Flow

<cite>
**Referenced Files in This Document**
- [App.tsx](file://src/App.tsx)
- [api.ts](file://src/lib/api.ts)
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
This document explains the React application’s state management patterns with a focus on centralized state in the root component, API client integration for data fetching and mutations, staged queue storage for batch operations and offline support, data synchronization strategies, error handling patterns, and performance optimizations such as debounced filtering and memoized computations. It also clarifies how local UI state relates to server-side data consistency.

## Project Structure
The state management spans three primary areas:
- Centralized UI and data state in the root component
- A typed API client that encapsulates all network requests
- IndexedDB-backed staged queue storage for batch operations and offline resilience

```mermaid
graph TB
subgraph "Root App"
A["App.tsx<br/>Centralized state"]
end
subgraph "Data Layer"
B["api.ts<br/>Typed HTTP client"]
C["stagedQueueStorage.ts<br/>IndexedDB queue"]
end
subgraph "Types"
D["types.ts<br/>Binder, BatchStagedItem, etc."]
end
A --> B
A --> C
B --> D
C --> D
```

**Diagram sources**
- [App.tsx:34-109](file://src/App.tsx#L34-L109)
- [api.ts:17-30](file://src/lib/api.ts#L17-L30)
- [stagedQueueStorage.ts:115-208](file://src/lib/stagedQueueStorage.ts#L115-L208)
- [types.ts:34-66](file://src/types.ts#L34-L66)
- [types.ts:184-220](file://src/types.ts#L184-L220)

**Section sources**
- [App.tsx:34-109](file://src/App.tsx#L34-L109)
- [api.ts:17-30](file://src/lib/api.ts#L17-L30)
- [stagedQueueStorage.ts:115-208](file://src/lib/stagedQueueStorage.ts#L115-L208)
- [types.ts:34-66](file://src/types.ts#L34-L66)
- [types.ts:184-220](file://src/types.ts#L184-L220)

## Core Components
- Centralized state in App.tsx holds:
  - Data stores: binders, locations, categories
  - Filter states: search, status, category, cabinet, sort fields
  - UI control states: active view, modals, drawer selection, label seeds
  - Derived counts computed via useMemo
  - Debounced filter refresh via useEffect + setTimeout
- API client api.ts provides:
  - Typed request wrapper with JSON content type and error normalization
  - Query builders for binders and other endpoints
  - Mutations for binder updates, circulation, batch commit, categories, locations, audits, reports
- Staged queue storage stagedQueueStorage.ts provides:
  - IndexedDB persistence for batch items and metadata
  - Validation of stored items before restoration
  - Queued writes to avoid concurrent transaction conflicts
  - Recovery of pending QR scanning state across sessions

**Section sources**
- [App.tsx:34-142](file://src/App.tsx#L34-L142)
- [api.ts:17-30](file://src/lib/api.ts#L17-L30)
- [api.ts:161-173](file://src/lib/api.ts#L161-L173)
- [api.ts:223-248](file://src/lib/api.ts#L223-L248)
- [stagedQueueStorage.ts:115-208](file://src/lib/stagedQueueStorage.ts#L115-L208)

## Architecture Overview
The application uses a top-down state model where the root component owns shared data and UI state, delegates data fetching/mutations to a typed API client, and persists batch work-in-progress using an IndexedDB-backed staged queue.

```mermaid
sequenceDiagram
participant UI as "App.tsx"
participant API as "api.ts"
participant IDX as "stagedQueueStorage.ts"
participant SRV as "Server"
UI->>API : getLocations(), getCategories(), getBinders()
API->>SRV : HTTP GET /api/locations, /api/categories, /api/binders
SRV-->>API : JSON payloads
API-->>UI : Typed results
UI->>UI : setState(allBinders, locations, categories)
UI->>API : checkBatchDuplicates(items), commitBatch(items)
API->>SRV : HTTP POST /api/binders/check-duplicates, /api/binders/batch
SRV-->>API : {matches}, {count, binders}
API-->>UI : Results
UI->>IDX : saveStagedQueue(items, pendingQrTempId)
IDX->>IDX : IndexedDB write (queued)
```

**Diagram sources**
- [App.tsx:59-93](file://src/App.tsx#L59-L93)
- [api.ts:161-173](file://src/lib/api.ts#L161-L173)
- [api.ts:207-248](file://src/lib/api.ts#L207-L248)
- [stagedQueueStorage.ts:198-208](file://src/lib/stagedQueueStorage.ts#L198-L208)

## Detailed Component Analysis

### Centralized State in App.tsx
Responsibilities:
- Owns core data stores: allBinders, filteredBinders, locations, categories
- Manages registry filters: search, statusFilter, categoryFilter, cabinetFilter, sortBy, sortDir
- Controls UI state: activeView, mobileMenuOpen, quickFindOpen, inspectedBinderId, labelSeedIds
- Loads reference data and filtered binders concurrently or based on filter changes
- Debounces filter changes to reduce network calls
- Computes derived metrics like borrowedCount and overdueCount

Key flows:
- Initial load: fetches locations, categories, and unfiltered binders
- Filter change: debounced reload of filtered binders
- Refresh: re-fetches reference data and filtered binders
- Keyboard shortcuts: toggles Quick Find modal

```mermaid
flowchart TD
Start(["Mount App"]) --> LoadRef["loadReferenceData()<br/>getLocations, getCategories, getBinders"]
LoadRef --> SetStores["setState(allBinders, locations, categories)"]
SetStores --> DeferFilter{"Filters changed?"}
DeferFilter --> |Yes| Debounce["setTimeout(loadFilteredBinders, 100ms)"]
Debounce --> FetchFiltered["getBinders(params)"]
FetchFiltered --> SetFiltered["setState(filteredBinders)"]
DeferFilter --> |No| Idle["Idle"]
SetFiltered --> Idle
```

**Diagram sources**
- [App.tsx:59-109](file://src/App.tsx#L59-L109)

**Section sources**
- [App.tsx:34-142](file://src/App.tsx#L34-L142)

### API Client Integration in api.ts
Patterns:
- Centralized request helper sets Content-Type and normalizes errors
- URLSearchParams used to build query strings for list endpoints
- Strongly typed methods for reads and mutations
- Dedicated methods for batch duplicate checking and committing
- Token-based headers for training-related endpoints

Notable methods:
- getBinders(params): builds query string from optional filters and sorting
- checkBatchDuplicates(items): validates potential duplicates before commit
- commitBatch(items, operatorName): submits batch of new binders
- updateBinder(id, payload): partial update of a binder
- circulateBinder(id, payload): record circulation actions
- getLocations/getCategories and their create/update/delete variants
- getCirculationLogs, audit endpoints, reports

Error handling:
- Non-OK responses throw normalized Error messages
- JSON parsing fallback ensures non-JSON bodies do not break flow

```mermaid
classDiagram
class ApiClient {
+request(url, options) Promise
+getBinders(params) Promise~Binder[]~
+checkBatchDuplicates(items) Promise
+commitBatch(items, operatorName) Promise
+updateBinder(id, payload) Promise
+circulateBinder(id, payload) Promise
+getLocations() Promise
+createLocation(payload) Promise
+deleteLocation(id) Promise
+getCategories() Promise
+createCategory(payload) Promise
+updateCategory(id, payload) Promise
+deleteCategory(id) Promise
+getCirculationLogs(action) Promise
+getAudits() Promise
+createAudit(payload) Promise
+getAuditDetail(id) Promise
+scanAuditItem(auditId, payload) Promise
+completeAudit(auditId) Promise
+getReports() Promise
}
```

**Diagram sources**
- [api.ts:17-30](file://src/lib/api.ts#L17-L30)
- [api.ts:161-173](file://src/lib/api.ts#L161-L173)
- [api.ts:207-248](file://src/lib/api.ts#L207-L248)
- [api.ts:250-296](file://src/lib/api.ts#L250-L296)
- [api.ts:298-347](file://src/lib/api.ts#L298-L347)
- [api.ts:349-392](file://src/lib/api.ts#L349-L392)

**Section sources**
- [api.ts:17-30](file://src/lib/api.ts#L17-L30)
- [api.ts:161-173](file://src/lib/api.ts#L161-L173)
- [api.ts:207-248](file://src/lib/api.ts#L207-L248)
- [api.ts:250-296](file://src/lib/api.ts#L250-L296)
- [api.ts:298-347](file://src/lib/api.ts#L298-L347)
- [api.ts:349-392](file://src/lib/api.ts#L349-L392)

### Staged Queue Storage for Batch Operations and Offline Support
Mechanisms:
- IndexedDB database and object stores for staged items and queue metadata
- Schema versioning and migration on open
- Strict validation of persisted items before restoring into memory
- Queued write pipeline to serialize IndexedDB transactions
- Recovery of pending QR temp ID to resume scanning workflow after reload

Lifecycle:
- loadStagedQueue(): opens DB, reads items and metadata, validates, returns normalized queue
- saveStagedQueue(): snapshots current items, computes diffs, queues a single write transaction
- On restore, scanning state is reset to queued; pending QR item is preserved only if still valid

```mermaid
flowchart TD
LStart(["loadStagedQueue()"]) --> OpenDB["openDatabase()"]
OpenDB --> ReadItems["getAll(items)"]
ReadItems --> ReadMeta["get(metadata)"]
ReadMeta --> Validate{"All items valid?"}
Validate --> |No| ThrowErr["throw invalid data error"]
Validate --> |Yes| Normalize["Normalize scanning state<br/>Reset 'scanning' -> 'queued'"]
Normalize --> Return["Return {items, pendingQrTempId}"]
SStart(["saveStagedQueue(items, pendingQrTempId)"]) --> Snapshot["Snapshot items"]
Snapshot --> Diff["Compute changed/removed vs persisted"]
Diff --> WriteTx["Write transaction<br/>put items, delete removed, update metadata"]
WriteTx --> Persist["Update in-memory maps"]
```

**Diagram sources**
- [stagedQueueStorage.ts:24-59](file://src/lib/stagedQueueStorage.ts#L24-L59)
- [stagedQueueStorage.ts:115-154](file://src/lib/stagedQueueStorage.ts#L115-L154)
- [stagedQueueStorage.ts:156-196](file://src/lib/stagedQueueStorage.ts#L156-L196)
- [stagedQueueStorage.ts:198-208](file://src/lib/stagedQueueStorage.ts#L198-L208)

**Section sources**
- [stagedQueueStorage.ts:24-59](file://src/lib/stagedQueueStorage.ts#L24-L59)
- [stagedQueueStorage.ts:115-154](file://src/lib/stagedQueueStorage.ts#L115-L154)
- [stagedQueueStorage.ts:156-196](file://src/lib/stagedQueueStorage.ts#L156-L196)
- [stagedQueueStorage.ts:198-208](file://src/lib/stagedQueueStorage.ts#L198-L208)

### Data Synchronization Strategies
- Initial sync: loadReferenceData fetches locations, categories, and full binder list concurrently
- Filtered sync: loadFilteredBinders constructs query params from filter state and updates filteredBinders
- Post-mutation refresh: views call refreshAll to re-sync both reference data and filtered results
- Batch commit: after successful commit, parent components can trigger refreshAll and optionally seed label printing

Consistency considerations:
- Local UI state reflects server responses immediately after successful mutations
- Errors are surfaced through loadError state for user feedback
- Staged queue persists work-in-progress independently of server availability

**Section sources**
- [App.tsx:59-98](file://src/App.tsx#L59-L98)
- [api.ts:161-173](file://src/lib/api.ts#L161-L173)
- [api.ts:223-248](file://src/lib/api.ts#L223-L248)

### Error Handling Patterns
- Network layer: request helper throws normalized Error when response is not OK
- UI layer: catch blocks set loadError message and clear previous errors on success
- Staged queue: IndexedDB errors reject promises; invalid stored data throws descriptive errors
- Training endpoints: require token headers; failures surface as standard request errors

Best practices observed:
- Centralized error normalization at the request layer
- Explicit try/catch around async data loading
- Defensive JSON parsing fallback to avoid crashes on malformed responses

**Section sources**
- [api.ts:17-30](file://src/lib/api.ts#L17-L30)
- [App.tsx:59-93](file://src/App.tsx#L59-L93)
- [stagedQueueStorage.ts:115-154](file://src/lib/stagedQueueStorage.ts#L115-L154)

### Performance Optimization Techniques
- Debounced filtering: useEffect with setTimeout delays filtered reload by 100ms to coalesce rapid filter changes
- Memoization: useMemo computes borrowedCount and overdueCount based on allBinders
- Concurrent fetching: Promise.all loads reference data in parallel
- Efficient queries: URLSearchParams avoids unnecessary parameters
- IndexedDB write queuing: serialized writes prevent transaction contention

Recommendations:
- Consider increasing debounce window for very large datasets
- Add pagination or virtualization for large binder lists
- Cache frequent read-only data (e.g., locations, categories) longer to reduce network usage

**Section sources**
- [App.tsx:104-133](file://src/App.tsx#L104-L133)
- [api.ts:161-173](file://src/lib/api.ts#L161-L173)
- [stagedQueueStorage.ts:198-208](file://src/lib/stagedQueueStorage.ts#L198-L208)

### Relationship Between Local State and Server-Side Consistency
- Local state mirrors server responses after successful fetches and mutations
- Filter state drives server-side queries rather than client-side filtering for large datasets
- Staged queue maintains independent local state for batch operations until committed
- After mutations, components call refreshAll to reconcile local state with server truth

```mermaid
stateDiagram-v2
[*] --> Loaded
Loaded --> Filtering : "filter change"
Filtering --> Loaded : "debounced reload"
Loaded --> Mutating : "mutation"
Mutating --> Loaded : "success + refreshAll"
Mutating --> Loaded : "error + show loadError"
```

[No sources needed since this diagram shows conceptual workflow, not actual code structure]

## Dependency Analysis
High-level dependencies:
- App.tsx depends on api.ts for data access and stagedQueueStorage.ts for persistence
- api.ts depends on types.ts for strongly-typed payloads and responses
- stagedQueueStorage.ts depends on types.ts for BatchStagedItem shape

```mermaid
graph LR
App["App.tsx"] --> Api["api.ts"]
App --> Queue["stagedQueueStorage.ts"]
Api --> Types["types.ts"]
Queue --> Types
```

**Diagram sources**
- [App.tsx:1-18](file://src/App.tsx#L1-L18)
- [api.ts:1-15](file://src/lib/api.ts#L1-L15)
- [stagedQueueStorage.ts:1-1](file://src/lib/stagedQueueStorage.ts#L1-L1)
- [types.ts:34-66](file://src/types.ts#L34-L66)
- [types.ts:184-220](file://src/types.ts#L184-L220)

**Section sources**
- [App.tsx:1-18](file://src/App.tsx#L1-L18)
- [api.ts:1-15](file://src/lib/api.ts#L1-L15)
- [stagedQueueStorage.ts:1-1](file://src/lib/stagedQueueStorage.ts#L1-L1)
- [types.ts:34-66](file://src/types.ts#L34-L66)
- [types.ts:184-220](file://src/types.ts#L184-L220)

## Performance Considerations
- Debouncing filter changes reduces redundant network calls during rapid typing or multi-filter updates
- Memoized derived counts avoid recomputation on unrelated renders
- Parallel fetching of reference data improves initial load time
- IndexedDB write queuing prevents transaction conflicts and reduces I/O overhead
- For large registries, consider server-side pagination and client-side virtualization to maintain responsiveness

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- Network errors: Check loadError state; ensure server is reachable and endpoints return expected JSON
- Invalid staged data: loadStagedQueue throws when stored items fail validation; clear IndexedDB or fix schema
- Blocked IndexedDB: Another tab may hold the database; close conflicting tabs or handle blocked events
- Missing tokens: Training endpoints require x-training-token header; verify token configuration

Debugging tips:
- Inspect browser DevTools Network tab for request/response shapes
- Use IndexedDB inspector to validate staged items and metadata
- Log error messages thrown by api.request and stagedQueueStorage functions

**Section sources**
- [api.ts:17-30](file://src/lib/api.ts#L17-L30)
- [stagedQueueStorage.ts:24-59](file://src/lib/stagedQueueStorage.ts#L24-L59)
- [stagedQueueStorage.ts:115-154](file://src/lib/stagedQueueStorage.ts#L115-L154)

## Conclusion
The application employs a clear, centralized state model in the root component, a typed API client for consistent data access, and a robust staged queue backed by IndexedDB for resilient batch operations. Debounced filtering and memoized computations improve performance, while explicit error handling and refresh strategies maintain consistency between local UI state and server-side data. These patterns provide a solid foundation for scalable feature growth and reliable offline-capable workflows.