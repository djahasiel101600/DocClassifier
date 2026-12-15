# Binder Management Endpoints

<cite>
**Referenced Files in This Document**
- [server.ts](file://server.ts)
- [api.ts](file://src/lib/api.ts)
- [types.ts](file://src/types.ts)
- [listSort.ts](file://src/lib/listSort.ts)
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
This document provides comprehensive API documentation for binder management endpoints. It covers listing, retrieving, creating, updating, and deleting binders; OCR metadata validation; status transitions; location and category assignment; circulation tracking; search, filtering, sorting, and pagination controls; as well as batch operations and complex queries.

## Project Structure
The binder management functionality is implemented on the server side with Express routes and validated against TypeScript types used by the frontend client library.

```mermaid
graph TB
subgraph "Server"
S["Express Routes<br/>server.ts"]
DB["SQLite Database"]
end
subgraph "Client Library"
C["Frontend API Client<br/>src/lib/api.ts"]
T["TypeScript Types<br/>src/types.ts"]
L["Sorting Configuration<br/>src/lib/listSort.ts"]
end
C --> S
S --> DB
C --> T
S --> L
```

**Diagram sources**
- [server.ts:1000-1148](file://server.ts#L1000-L1148)
- [server.ts:1968-2205](file://server.ts#L1968-L2205)
- [api.ts:161-177](file://src/lib/api.ts#L161-L177)
- [types.ts:34-66](file://src/types.ts#L34-L66)
- [listSort.ts:15-32](file://src/lib/listSort.ts#L15-L32)

**Section sources**
- [server.ts:1000-1148](file://server.ts#L1000-L1148)
- [server.ts:1968-2205](file://server.ts#L1968-L2205)
- [api.ts:161-177](file://src/lib/api.ts#L161-L177)
- [types.ts:34-66](file://src/types.ts#L34-L66)
- [listSort.ts:15-32](file://src/lib/listSort.ts#L15-L32)

## Core Components
- Binder object model and statuses are defined in TypeScript types.
- The server implements all binder CRUD endpoints, including list with filters/sort, single retrieval, batch creation, partial update, deletion, circulation actions, bulk relocation, duplicate checks, field corrections, and new bulk status, category, and loan operations.
- The client library exposes typed methods that map to these endpoints.
- Sorting configuration is centralized in a shared module so both server and client use the same allowed sort keys and SQL expressions.

Key data structures:
- BinderStatus: available, borrowed, relocated, missing
- CirculationAction: pulled_out, borrowed, returned, relocated, marked_missing (plus indexed/audited for logs)
- Binder fields include identifiers, OCR metadata, category/location references, circulation state, timestamps, and optional cover image URL.

**Section sources**
- [types.ts:1-10](file://src/types.ts#L1-L10)
- [types.ts:34-66](file://src/types.ts#L34-L66)
- [server.ts:1000-1148](file://server.ts#L1000-L1148)
- [server.ts:1968-2205](file://server.ts#L1968-L2205)
- [listSort.ts:15-32](file://src/lib/listSort.ts#L15-L32)

## Architecture Overview
Binder endpoints follow a consistent pattern:
- Input validation and parameter normalization
- Optional OCR schema/metadata validation
- Database transactions for consistency
- Enriched response mapping (joins to categories and locations)
- Standardized error responses

```mermaid
sequenceDiagram
participant FE as "Frontend"
participant API as "Express Routes<br/>server.ts"
participant SORT as "Sorting Config<br/>listSort.ts"
participant DB as "SQLite"
FE->>API : GET /api/binders?search&status&categoryId&locationId&cabinet&overdueOnly&sortBy&sortDir
API->>SORT : Resolve sortBy key to SQL columns
SORT-->>API : sql[] + default direction
API->>DB : SELECT binders + JOINs with WHERE + ORDER BY
DB-->>API : Rows
API-->>FE : Array of Binder objects
FE->>API : POST /api/binders/batch { items[], operatorName }
API->>DB : INSERT binders, INSERT logs, UPDATE reserved_stickers
DB-->>API : lastInsertRowid[]
API-->>FE : { count, binders[] }
FE->>API : PATCH /api/binders/ : id { title, unitCode, seriesCode, dateCoverage, volumeInfo, categoryId, homeLocationId, notes, metadata }
API->>DB : UPDATE binders
DB-->>API : updated row
API-->>FE : Binder object
FE->>API : DELETE /api/binders/ : id
API->>DB : DELETE FROM binders
DB-->>API : changes
API-->>FE : { deleted : true }
FE->>API : GET /api/binders/ : id
API->>DB : SELECT binder + circulation_logs
DB-->>API : Row + Logs
API-->>FE : { binder, logs[] }
```

**Diagram sources**
- [server.ts:1000-1148](file://server.ts#L1000-L1148)
- [server.ts:1200-1240](file://server.ts#L1200-L1240)
- [server.ts:1405-1522](file://server.ts#L1405-L1522)
- [server.ts:1524-1571](file://server.ts#L1524-L1571)
- [server.ts:1693-1706](file://server.ts#L1693-L1706)
- [server.ts:1085-1125](file://server.ts#L1085-L1125)
- [listSort.ts:15-32](file://src/lib/listSort.ts#L15-L32)

## Detailed Component Analysis

### List Binders
- Endpoint: GET /api/binders
- Purpose: List binders with filtering, sorting, and no pagination (returns all matching rows).
- Query parameters:
  - search: substring match across multiple text fields
  - status: one of available, borrowed, relocated, missing
  - categoryId: numeric filter
  - locationId: numeric filter
  - cabinet: exact cabinet name filter
  - overdueOnly: boolean flag to return only borrowed binders with due_date before today
  - sortBy: supported keys are defined centrally; see below
  - sortDir: asc or desc (default DESC)
- Response: array of Binder objects.

Search behavior:
- Search matches title, binder_code, qr_token, unit_code, series_code, date_coverage, metadata_json, ocr_raw_text, current_borrower, cabinet, shelf.
- User input is escaped so special LIKE characters such as %, _, and ! are matched literally.

Sorting behavior:
- Sorting is whitelisted using a centralized configuration.
- Supported sort keys:
  - title
  - binderCode
  - qrToken
  - status
  - category
  - location
  - dateCoverage
  - dueDate
  - borrower
  - createdAt
  - updatedAt
- Default sort is updatedAt DESC.
- Multi-column keys, such as location, apply the requested direction consistently across all columns.

Filtering behavior:
- Status must be one of the four allowed values.
- Overdue-only implies status=borrowed AND due_date not null AND due_date < today.

Pagination:
- Not implemented; returns all matching rows. Clients should implement client-side pagination if needed.

Example request:
- GET /api/binders?status=borrowed&overdueOnly=true&sortBy=updatedAt&sortDir=desc

Example response:
- Array of Binder objects.

**Updated**
- Added multi-value and prefix filters: statusIn, categoryIds, cabinetIn, shelfIn, dueDateBefore, dueDateAfter, dateCoverageContains, borrowerContains, qrTokenPrefix, and binderCodePrefix.
- All new filters are parameterized and combined with existing filters through an AND-based WHERE clause.
- Escaped LIKE patterns remain safe for wildcard characters.

**Section sources**
- [server.ts:1000-1148](file://server.ts#L1000-L1148)
- [server.ts:247-252](file://server.ts#L247-L252)
- [listSort.ts:15-32](file://src/lib/listSort.ts#L15-L32)
- [api.ts:161-173](file://src/lib/api.ts#L161-L173)

### Retrieve Single Binder
- Endpoint: GET /api/binders/:id
- Purpose: Get a single binder plus its circulation timeline.
- Path parameter: id (positive integer)
- Response: { binder: Binder, logs: CirculationLog[] }

Error handling:
- Invalid ID returns 400.
- Not found returns 404.

Circulation logs:
- Includes from/to location labels, actor, department, due date, notes, and timestamp.

**Section sources**
- [server.ts:1200-1240](file://server.ts#L1200-L1240)
- [api.ts:175-177](file://src/lib/api.ts#L175-L177)

### Create Binders (Batch)
- Endpoint: POST /api/binders/batch
- Purpose: Batch create binders from staged items, validate OCR metadata, persist cover images, reserve stickers, and log intake.
- Request body:
  - items: array of item objects
  - operatorName: string (defaults to "Intake Desk")
- Each item supports:
  - title (required), unitCode, seriesCode, dateCoverage, volumeInfo
  - rawCoverText, imageBase64, mimeType
  - categoryId, locationId, notes
  - preAssignedBinderCode, preAssignedQrToken
  - documentType, schemaVersion, metadata (validated against OCR schema)
- Validation:
  - Title required per item.
  - OCR metadata validated via validateBinderMetadata using existing document_type/schema_version.
  - Cover image saved to disk and path stored.
  - Pre-assigned codes/tokens checked for duplicates.
- Response: { count, binders[] } with created binders.

OCR metadata validation rules:
- If no schema provided and no metadata, treated as empty metadata.
- If schema provided, metadata keys must exist in schema, values must be strings <= 2000 chars.
- Required fields must be non-empty strings.
- Select fields must use configured options.
- Boolean fields must be Yes/No when present.
- Number fields must be numeric strings.

Sticker reservation:
- Reserved stickers can be consumed by providing preAssignedBinderCode/preAssignedQrToken.

Duplicate detection:
- Rejects if binder_code or qr_token already assigned to an indexed binder.

**Section sources**
- [server.ts:1405-1522](file://server.ts#L1405-L1522)
- [server.ts:453-508](file://server.ts#L453-L508)
- [api.ts:223-248](file://src/lib/api.ts#L223-248)

### Update Binder Metadata
- Endpoint: PATCH /api/binders/:id
- Purpose: Partially update binder metadata and related fields.
- Allowed fields:
  - title, unitCode, seriesCode, dateCoverage, volumeInfo
  - categoryId, homeLocationId, notes
  - metadata (validated against existing document_type/schema_version)
- Behavior:
  - Validates metadata if provided.
  - Updates only provided fields.
  - Returns updated binder.

Validation:
- Same OCR metadata validation as batch creation.

**Section sources**
- [server.ts:1524-1571](file://server.ts#L1524-L1571)
- [api.ts:250-268](file://src/lib/api.ts#L250-268)

### Delete Binder
- Endpoint: DELETE /api/binders/:id
- Purpose: Permanently delete a binder record.
- Behavior:
  - Validates ID.
  - Deletes row; returns 404 if not found.
  - Returns { deleted: true }.

Note:
- This is a hard delete, not soft delete.

**Section sources**
- [server.ts:1693-1706](file://server.ts#L1693-L1706)
- [api.ts:270-272](file://src/lib/api.ts#L270-272)

### Field Correction (Learning Signal)
- Endpoint: PATCH /api/binders/:id/correction
- Purpose: Allow clerks to correct engine-extracted fields and persist learning records.
- Request body:
  - corrections: array of { field, correctedValue }
  - operatorName: string
- Supported fields: title, unitCode, seriesCode, dateCoverage, volumeInfo
- Behavior:
  - Validates field names and values.
  - Persists correction records and updates binder fields.
  - Appends correction records to file for training export.
- Response: { corrections: number, binder: Binder }

**Section sources**
- [server.ts:1573-1691](file://server.ts#L1573-L1691)
- [api.ts:116-131](file://src/lib/api.ts#L116-L131)

### Circulate Binder
- Endpoint: POST /api/binders/:id/circulate
- Purpose: Perform circulation actions and transition binder status.
- Actions:
  - pulled_out: sets status to borrowed, requires actorName, optional department/dueDate, clears location
  - borrowed: same as pulled_out
  - returned: sets status to available, sets location/homeLocation to target or home, clears borrower info
  - relocated: sets status to relocated, requires targetLocationId, clears borrower info
  - marked_missing: sets status to missing, clears location
- Request body:
  - action, actorName, department, dueDate, targetLocationId, notes
- Behavior:
  - Validates action and required fields.
  - Updates binder and inserts circulation log within a transaction.
- Response: Updated Binder object.

Status transitions:
- borrowed/pulled_out -> borrowed
- returned -> available
- relocated -> relocated
- marked_missing -> missing

**Section sources**
- [server.ts:1708-1807](file://server.ts#L1708-L1807)
- [api.ts:274-289](file://src/lib/api.ts#L274-289)

### Bulk Relocate
- Endpoint: POST /api/binders/bulk-relocate
- Purpose: Relocate multiple binders to a target location in one call.
- Request body:
  - binderIds: array of positive integers
  - targetLocationId: positive integer
  - actorName: string (defaults to "Records Desk")
  - notes: string (defaults to "Bulk shelf relocation")
- Behavior:
  - Validates inputs and existence of target location.
  - Updates each binder to relocated, clears borrower info, logs each move.
- Response: { updatedCount: number }

**Section sources**
- [server.ts:1809-1851](file://server.ts#L1809-L1851)
- [api.ts:291-296](file://src/lib/api.ts#L291-296)

### Duplicate Check (Pre-commit)
- Endpoint: POST /api/binders/check-duplicates
- Purpose: Detect potential duplicates against registry and within the batch.
- Request body:
  - items: array of staged items with tempId, title, dateCoverage, unitCode, seriesCode, volumeInfo
- Behavior:
  - Normalizes titles/dates/series/volume.
  - Compares against existing binders and intra-batch items.
  - Returns matches grouped by tempId with reasons and context.
- Response: { matches: Record<string, DuplicateMatch[]> }

**Section sources**
- [server.ts:1234-1403](file://server.ts#L1234-1403)
- [api.ts:207-221](file://src/lib/api.ts#L207-221)

### QR Lookup
- Endpoint: GET /api/binders/by-qr/:token
- Purpose: Look up binder by QR token, FV:BND payload, or binder code.
- Behavior:
  - Normalizes input.
  - Returns binder and circulation logs.
- Response: { binder: Binder, logs: CirculationLog[] }

**Section sources**
- [server.ts:1150-1197](file://server.ts#L1150-L1197)
- [api.ts:179-183](file://src/lib/api.ts#L179-L183)

### Bulk Status Change
- Endpoint: POST /api/binders/bulk-status
- Purpose: Change the status of multiple binders in one call while recording circulation events.
- Request body:
  - binderIds: array of positive integers
  - status: one of available, borrowed, relocated, missing
  - actorName: string (defaults to "Records Desk")
  - department: optional string
  - dueDate: optional date string
  - targetLocationId: optional positive integer; ignored unless status is relocated
  - notes: string (defaults to a message describing the bulk status change)
- Behavior:
  - Requires at least one binder ID and a valid status.
  - Borrowed status requires actorName.
  - Optional targetLocationId is validated and must exist.
  - For each binder, updates status, location, home location, borrower, department, and due date according to the target status.
  - Inserts a corresponding circulation log entry per binder.
  - Runs inside a database transaction.
- Response: { updatedCount: number }

Status-specific behavior:
- available: clears borrower, department, and due date; restores location to current or home location; logs as returned.
- borrowed: clears location; sets borrower, department, and due date; logs as borrowed.
- relocated: sets location to targetLocationId or previous location; clears borrower, department, and due date; logs as relocated.
- missing: clears location; logs as marked_missing.

**Section sources**
- [server.ts:1968-2086](file://server.ts#L1968-L2086)

### Bulk Category Reassignment
- Endpoint: POST /api/binders/bulk-category
- Purpose: Reassign the category of multiple binders in one call.
- Request body:
  - binderIds: array of positive integers
  - categoryId: positive integer or null to clear category
  - actorName: string (defaults to "Records Desk")
  - notes: optional string
- Behavior:
  - Requires at least one binder ID.
  - Validates categoryId when provided.
  - Looks up the target category to determine the resulting code prefix.
  - Skips binders whose category is already the target.
  - Updates category_id and writes a categorized circulation log with a descriptive note.
  - Runs inside a database transaction.
- Response: { updatedCount: number }

**Section sources**
- [server.ts:2089-2159](file://server.ts#L2089-L2159)

### Bulk Loan Creation
- Endpoint: POST /api/binders/bulk-loan
- Purpose: Mark multiple binders as borrowed and assign borrower information in one call.
- Request body:
  - binderIds: array of positive integers
  - borrower: required string
  - department: optional string
  - dueDate: optional date string
  - notes: string (defaults to "Bulk loan creation")
- Behavior:
  - Requires at least one binder ID and a borrower name.
  - Sets status to borrowed, clears location, and assigns borrower, department, and due date.
  - Writes a borrowed circulation log per binder.
  - Runs inside a database transaction.
- Response: { updatedCount: number }

**Section sources**
- [server.ts:2162-2205](file://server.ts#L2162-L2205)

### Locations CRUD
- GET /api/locations: lists locations with binder counts.
- POST /api/locations: creates a location with zone, cabinet, shelf, capacity, and description.
- DELETE /api/locations/:id: deletes a location only when no binders reference it.

**Section sources**
- [server.ts:2207-2282](file://server.ts#L2207-L2282)

### Categories CRUD
- GET /api/categories: lists categories with binder counts.
- POST /api/categories: creates a category with name, code prefix, keywords, and description.
- PATCH /api/categories/:id: updates category details after validating existence.

**Section sources**
- [server.ts:2284-2350](file://server.ts#L2284-L2350)

## Dependency Analysis
- Server routes depend on SQLite database and helper functions for OCR schema validation, metadata parsing, binder row mapping, CSV parameter parsing, date parsing, and binder ID parsing.
- Client library depends on TypeScript types for request/response shapes and uses fetch-based request wrapper.
- Sorting configuration is shared between server and client through a central module.

```mermaid
classDiagram
class Binder {
+number id
+string binderCode
+string qrToken
+string title
+string unitCode
+string seriesCode
+string dateCoverage
+string volumeInfo
+string documentType
+number schemaVersion
+Record~string,string~ metadata
+OcrMetadataField[] metadataSchema
+string ocrRawText
+string coverImageUrl
+number categoryId
+string categoryName
+string categoryPrefix
+number locationId
+number homeLocationId
+string locationLabel
+string cabinet
+string shelf
+string zone
+string homeLocationLabel
+BinderStatus status
+string currentBorrower
+string borrowerDept
+string dueDate
+string notes
+string createdAt
+string updatedAt
}
class CirculationLog {
+number id
+number binderId
+string binderCode
+string binderTitle
+CirculationAction action
+number fromLocationId
+string fromLocationLabel
+number toLocationId
+string toLocationLabel
+string actorName
+string department
+string dueDate
+string notes
+string createdAt
}
Binder --> CirculationLog : "has many"
```

**Diagram sources**
- [types.ts:34-66](file://src/types.ts#L34-L66)
- [types.ts:89-104](file://src/types.ts#L89-L104)

**Section sources**
- [types.ts:34-66](file://src/types.ts#L34-L66)
- [types.ts:89-104](file://src/types.ts#L89-L104)

## Performance Considerations
- Listing binders does not paginate; large result sets may impact performance. Consider implementing client-side pagination or adding server-side limits.
- New multi-value and prefix filters expand WHERE clauses but remain parameterized; avoid excessively long CSV lists for statusIn, categoryIds, cabinetIn, and shelfIn.
- Batch operations run inside database transactions to ensure atomicity; keep batches reasonable in size.
- OCR metadata validation adds overhead; ensure schemas are minimal and fields are necessary.
- Cover image storage is filesystem-bound; enforce size limits and consider CDN for serving.
- Centralized sorting reduces query construction complexity and ensures consistent ordering across clients.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common errors and resolutions:
- Invalid binder ID: Ensure ID is a positive integer.
- Binder not found: Verify ID exists before calling update/delete.
- Invalid circulation action: Use supported actions (pulled_out, borrowed, returned, relocated, marked_missing).
- Missing required fields: Provide actorName for borrowed/pulled_out; provide targetLocationId for returned/relocated.
- OCR metadata validation failures: Ensure metadata keys match schema, required fields are non-empty, select/boolean/number constraints are met.
- Batch creation failures: Ensure every item has a title; avoid duplicate pre-assigned codes/tokens.
- Unexpected search results containing wildcards: Ensure your search term does not unintentionally contain %, _, or !. These characters are now escaped so they match literally.
- Sort errors or unexpected order: Use one of the supported sortBy keys defined in the centralized sorting configuration.
- Bulk status change rejected: Provide at least one binder ID and a valid status; borrow status requires actorName; targetLocationId must be a valid existing location.
- Bulk category reassignment rejected: Provide at least one binder ID and a valid category ID or null; target category must exist when provided.
- Bulk loan creation rejected: Provide at least one binder ID and a borrower name.
- Expanded list filters returning no results: Verify statusIn, categoryIds, cabinetIn, shelfIn, dueDateBefore, dueDateAfter, dateCoverageContains, borrowerContains, qrTokenPrefix, and binderCodePrefix values match expected formats and existing data.

**Section sources**
- [server.ts:1000-1148](file://server.ts#L1000-L1148)
- [server.ts:1524-1571](file://server.ts#L1524-L1571)
- [server.ts:1708-1807](file://server.ts#L1708-L1807)
- [server.ts:1968-2205](file://server.ts#L1968-L2205)
- [server.ts:1405-1522](file://server.ts#L1405-L1522)
- [server.ts:247-252](file://server.ts#L247-L252)
- [listSort.ts:15-32](file://src/lib/listSort.ts#L15-L32)

## Conclusion
The binder management API provides robust CRUD operations, OCR metadata validation, circulation tracking, batch processing, and expanded bulk operations for status, category, and loan management. The list endpoint now supports richer filtering through multi-value and prefix parameters while remaining safe and parameterized. While pagination is not implemented on the list endpoint, clients can manage large datasets locally. Status transitions and location/category assignments are enforced through strict validation and logging, ensuring traceability and auditability. Search terms are safely escaped for LIKE queries, and sorting is centralized to guarantee consistent, whitelist-controlled ordering across the system.

[No sources needed since this section summarizes without analyzing specific files]