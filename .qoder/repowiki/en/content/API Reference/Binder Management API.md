# Binder Management API

<cite>
**Referenced Files in This Document**
- [server.ts](file://server.ts)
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
10. [Appendices](#appendices)

## Introduction
This document provides comprehensive API documentation for binder management endpoints. It covers creation, retrieval, updates, deletion, circulation, and batch operations for binders. It also documents OCR-assisted creation flows, filtering and search parameters, request/response schemas, validation rules, error handling, and authentication requirements. Concrete examples illustrate common use cases such as batch creation, searching by QR code or title, updating locations, managing circulation status, and bulk operations for status changes, category reassignment, and loan management.

## Project Structure
Binder management is implemented on the server side with Express routes and a SQLite database. The frontend client library defines typed request helpers that call these endpoints.

```mermaid
graph TB
Client["Frontend Client"]
ApiLib["Client API Library<br/>src/lib/api.ts"]
Server["Express Server<br/>server.ts"]
DB["SQLite Database"]
Engine["OCR Engine"]
Client --> ApiLib
ApiLib --> Server
Server --> DB
Server --> Engine
```

**Diagram sources**
- [server.ts:958-1034](file://server.ts#L958-L1034)
- [server.ts:1405-1522](file://server.ts#L1405-L1522)
- [server.ts:1524-1571](file://server.ts#L1524-L1571)
- [server.ts:1693-1706](file://server.ts#L1693-L1706)
- [server.ts:1708-1807](file://server.ts#L1708-L1807)
- [server.ts:1809-1851](file://server.ts#L1809-L1851)
- [server.ts:1968-2305](file://server.ts#L1968-L2305)
- [api.ts:161-183](file://src/lib/api.ts#L161-L183)
- [api.ts:223-296](file://src/lib/api.ts#L223-L296)
- [api.ts:321-356](file://src/lib/api.ts#L321-L356)

**Section sources**
- [server.ts:958-1034](file://server.ts#L958-L1034)
- [server.ts:1405-1522](file://server.ts#L1405-L1522)
- [server.ts:1524-1571](file://server.ts#L1524-L1571)
- [server.ts:1693-1706](file://server.ts#L1693-L1706)
- [server.ts:1708-1807](file://server.ts#L1708-L1807)
- [server.ts:1809-1851](file://server.ts#L1809-L1851)
- [server.ts:1968-2305](file://server.ts#L1968-L2305)
- [api.ts:161-183](file://src/lib/api.ts#L161-L183)
- [api.ts:223-296](file://src/lib/api.ts#L223-L296)
- [api.ts:321-356](file://src/lib/api.ts#L321-L356)

## Core Components
- Binder object model: fields, types, and optional metadata schema.
- Query parameters for listing binders with filtering and sorting.
- Batch creation endpoint supporting OCR-derived fields and preassigned stickers.
- Update endpoint for metadata and location changes.
- Circulation endpoint for borrowing, returning, relocating, and marking missing.
- Bulk relocation endpoint for moving multiple binders at once.
- **New**: Bulk status endpoint for changing status across multiple binders.
- **New**: Bulk category endpoint for reassigning categories across multiple binders.
- **New**: Bulk loan endpoint for creating loans across multiple binders.
- Duplicate detection helper for staged batches.

**Section sources**
- [types.ts:34-66](file://src/types.ts#L34-L66)
- [api.ts:32-41](file://src/lib/api.ts#L32-L41)
- [api.ts:207-296](file://src/lib/api.ts#L207-L296)
- [api.ts:321-356](file://src/lib/api.ts#L321-L356)

## Architecture Overview
The binder API exposes RESTful endpoints backed by SQLite. OCR processing is delegated to an external engine through HTTP calls. Authentication is token-based for training-related endpoints; binder endpoints do not require tokens but rely on application-level authorization.

```mermaid
sequenceDiagram
participant UI as "Client"
participant API as "Express Routes"
participant DB as "SQLite"
participant OCR as "OCR Engine"
UI->>API : POST /api/binders/batch
API->>DB : Validate & insert binders
API-->>UI : 201 {count, binders}
UI->>API : GET /api/binders?search=&status=&categoryId=&locationId=&cabinet=&overdueOnly&sortBy&sortDir
API->>DB : Filtered query + joins
API-->>UI : Array of binders
UI->>API : PATCH /api/binders/ : id
API->>DB : Update metadata/location/notes
API-->>UI : Updated binder
UI->>API : DELETE /api/binders/ : id
API->>DB : Delete binder
API-->>UI : {deleted : true}
UI->>API : POST /api/binders/ : id/circulate
API->>DB : Update status/location/borrower/due_date
API-->>UI : Updated binder
UI->>API : POST /api/binders/bulk-status
API->>DB : Bulk status update + logs
API-->>UI : {updatedCount}
UI->>API : POST /api/binders/bulk-category
API->>DB : Bulk category update + logs
API-->>UI : {updatedCount}
UI->>API : POST /api/binders/bulk-loan
API->>DB : Bulk loan creation + logs
API-->>UI : {updatedCount}
UI->>API : POST /api/engine/process
API->>OCR : Process imageBase64
OCR-->>API : OCR result
API-->>UI : OCR extraction result
```

**Diagram sources**
- [server.ts:958-1034](file://server.ts#L958-L1034)
- [server.ts:1405-1522](file://server.ts#L1405-L1522)
- [server.ts:1524-1571](file://server.ts#L1524-L1571)
- [server.ts:1693-1706](file://server.ts#L1693-L1706)
- [server.ts:1708-1807](file://server.ts#L1708-L1807)
- [server.ts:1809-1851](file://server.ts#L1809-L1851)
- [server.ts:1968-2305](file://server.ts#L1968-L2305)
- [server.ts:764-956](file://server.ts#L764-L956)

## Detailed Component Analysis

### Binder Object Schema
The binder response includes core identifiers, descriptive fields, OCR-derived data, category and location references, circulation state, and timestamps. Optional custom metadata is validated against an active OCR schema when present.

Key fields include:
- Identifiers: id, binderCode, qrToken
- Descriptive: title, unitCode, seriesCode, dateCoverage, volumeInfo
- OCR: ocrRawText, coverImageUrl, metadata, metadataSchema
- Category: categoryId, categoryName, categoryPrefix
- Location: locationId, homeLocationId, cabinet, shelf, zone, locationLabel, homeLocationLabel
- Circulation: status, currentBorrower, borrowerDept, dueDate, notes
- Timestamps: createdAt, updatedAt

**Section sources**
- [types.ts:34-66](file://src/types.ts#L34-L66)
- [server.ts:181-219](file://server.ts#L181-L219)

### List Binders (GET /api/binders)
Returns a filtered, sorted list of binders. Supports search across multiple text fields, status filter, category filter, location filter, cabinet filter, overdue-only filter, and sorting options.

Query parameters:
- search: substring match across title, binder_code, qr_token, unit_code, series_code, date_coverage, metadata_json, ocr_raw_text, current_borrower, cabinet, shelf
- status: one of available, borrowed, relocated, missing
- categoryId: numeric ID
- locationId: numeric ID
- cabinet: exact cabinet label
- overdueOnly: boolean flag "true" returns borrowed items with past due dates
- sortBy: title, binderCode, status, updatedAt, createdAt, location
- sortDir: asc or desc; defaults to DESC

Response:
- Array of binder objects

Error handling:
- 500 if internal query fails

**Section sources**
- [server.ts:958-1034](file://server.ts#L958-L1034)
- [api.ts:161-173](file://src/lib/api.ts#L161-L173)

### Lookup Binder by QR Token or Code (GET /api/binders/by-qr/:token)
Looks up a binder by QR token, FV:BND payload, or binder code. Returns the binder and its circulation log timeline.

Path parameter:
- token: QR token, binder code, or FV:BND:<altCode>:<token>

Response:
- binder: binder object
- logs: array of circulation log entries

Errors:
- 400 if token is empty
- 404 if no binder matches

**Section sources**
- [server.ts:1036-1083](file://server.ts#L1036-L1083)
- [api.ts:179-183](file://src/lib/api.ts#L179-L183)

### Get Single Binder (GET /api/binders/:id)
Retrieves a single binder by numeric ID along with its circulation log timeline.

Path parameter:
- id: positive integer

Response:
- binder: binder object
- logs: array of circulation log entries

Errors:
- 400 if id is invalid
- 404 if binder not found

**Section sources**
- [server.ts:1085-1125](file://server.ts#L1085-L1125)
- [api.ts:175-177](file://src/lib/api.ts#L175-L177)

### Batch Create Binders (POST /api/binders/batch)
Creates multiple binders in a transaction. Each item can include OCR-derived fields, cover image, category, location, notes, and optional preassigned sticker codes/tokens. Metadata is validated against the active OCR schema when provided.

Request body:
- items: array of staged items
  - Required per item: title
  - Optional: unitCode, seriesCode, dateCoverage, volumeInfo, rawCoverText, imageBase64, mimeType, categoryId, locationId, notes, preAssignedBinderCode, preAssignedQrToken, documentType, schemaVersion, metadata
- operatorName: string; defaults to "Intake Desk"

Validation:
- At least one item required
- Every binder must have a title
- Preassigned codes/tokens must not already be assigned
- Metadata validated against active schema if provided

Response:
- count: number of created binders
- binders: array of created binder objects

Errors:
- 400 for validation failures or duplicate preassigned codes
- 500 for unexpected errors

**Section sources**
- [server.ts:1405-1522](file://server.ts#L1405-L1522)
- [api.ts:223-248](file://src/lib/api.ts#L223-L248)

### Check Batch Duplicates (POST /api/binders/check-duplicates)
Pre-commit duplicate detection against existing registry records and within the same batch. Compares normalized titles, series, date coverage, and volume info.

Request body:
- items: array of staged items with tempId, title, dateCoverage, unitCode, seriesCode, volumeInfo

Response:
- matches: map from tempId to array of duplicate matches

Limits:
- Maximum 500 items per check

Errors:
- 400 if more than 500 items
- 500 on internal failure

**Section sources**
- [server.ts:1234-1403](file://server.ts#L1234-1403)
- [api.ts:207-221](file://src/lib/api.ts#L207-L221)

### Update Binder Metadata (PATCH /api/binders/:id)
Updates binder metadata, category, home location, and notes. If metadata is provided, it is validated against the active OCR schema.

Path parameter:
- id: positive integer

Request body (partial):
- title: string; defaults to existing if omitted
- unitCode: string or null
- seriesCode: string or null
- dateCoverage: string or null
- volumeInfo: string or null
- categoryId: number or null
- homeLocationId: number or null
- notes: string or null
- metadata: record<string,string>; validated against schema

Response:
- Updated binder object

Errors:
- 400 if id invalid or metadata invalid
- 404 if binder not found

**Section sources**
- [server.ts:1524-1571](file://server.ts#L1524-L1571)
- [api.ts:250-268](file://src/lib/api.ts#L250-L268)

### Field Correction (PATCH /api/binders/:id/correction)
Records clerk corrections for OCR-extracted fields and applies them to the binder. Also writes correction records for retraining.

Path parameter:
- id: positive integer

Request body:
- corrections: array of { field, correctedValue }
- operatorName: string

Accepted fields:
- title, unitCode, seriesCode, dateCoverage, volumeInfo

Response:
- corrections: number of accepted changes
- binder: updated binder

Errors:
- 400 if id invalid, unsupported field, or invalid corrections format
- 404 if binder not found

**Section sources**
- [server.ts:1573-1691](file://server.ts#L1573-L1691)
- [api.ts:119-131](file://src/lib/api.ts#L119-L131)

### Delete Binder (DELETE /api/binders/:id)
Deletes a binder by ID.

Path parameter:
- id: positive integer

Response:
- deleted: boolean

Errors:
- 400 if id invalid
- 404 if binder not found

**Section sources**
- [server.ts:1693-1706](file://server.ts#L1693-L1706)
- [api.ts:270-272](file://src/lib/api.ts#L270-L272)

### Circulate Binder (POST /api/binders/:id/circulate)
Manages binder circulation status and location. Supported actions: pulled_out, borrowed, returned, relocated, marked_missing. Updates status, location, borrower, department, due date, and logs the action.

Path parameter:
- id: positive integer

Request body:
- action: one of pulled_out, borrowed, returned, relocated, marked_missing
- actorName: string; required for pulled_out/borrowed
- department: string; optional
- dueDate: string; optional
- targetLocationId: number or null; required for returned/relocated
- notes: string; optional

Response:
- Updated binder object

Errors:
- 400 if id invalid, action invalid, actor name missing when required, or target location missing when required
- 404 if binder not found

**Section sources**
- [server.ts:1708-1807](file://server.ts#L1708-L1807)
- [api.ts:274-289](file://src/lib/api.ts#L274-L289)

### Bulk Relocate (POST /api/binders/bulk-relocate)
Moves multiple binders to a target location in a transaction and logs each move.

Request body:
- binderIds: array of positive integers
- targetLocationId: positive integer
- actorName: string; defaults to "Records Desk"
- notes: string; defaults to "Bulk shelf relocation"

Response:
- updatedCount: number of binders updated

Errors:
- 400 if binderIds empty or targetLocationId invalid
- 404 if target location does not exist

**Section sources**
- [server.ts:1809-1851](file://server.ts#L1809-L1851)
- [api.ts:291-296](file://src/lib/api.ts#L291-L296)

### Bulk Status Change (POST /api/binders/bulk-status)
**New** Changes the status of multiple binders in a transaction. Supports setting binders as available, borrowed, relocated, or missing. Automatically handles location clearing, borrower assignment, and due date management based on the target status.

Request body:
- binderIds: array of positive integers
- status: one of available, borrowed, relocated, missing
- actorName: string; defaults to "Records Desk"
- department: string; optional
- dueDate: string; optional
- notes: string; defaults to "Bulk status change to [status]"
- targetLocationId: number or null; optional for relocated status

Validation:
- At least one binder ID required
- Valid status required
- Borrower name required when setting status to "borrowed"
- Target location must exist if provided

Status behavior:
- available: clears borrower, sets location to previous location or home location
- borrowed: clears location, sets borrower, department, and due date
- relocated: sets location to target location, clears borrower
- missing: clears location, marks as missing

Response:
- updatedCount: number of binders successfully updated

Errors:
- 400 if binderIds empty, invalid status, or missing borrower for borrowed status
- 404 if target location does not exist

**Section sources**
- [server.ts:1968-2086](file://server.ts#L1968-L2086)
- [api.ts:321-336](file://src/lib/api.ts#L321-L336)

### Bulk Category Reassignment (POST /api/binders/bulk-category)
**New** Reassigns the category of multiple binders in a transaction. Can set binders to a specific category or clear their category assignment. Automatically generates appropriate log entries for category changes.

Request body:
- binderIds: array of positive integers
- categoryId: number or null; null clears the category
- actorName: string; defaults to "Records Desk"
- notes: string; optional

Validation:
- At least one binder ID required
- Valid category ID or null required
- Target category must exist if specified

Response:
- updatedCount: number of binders successfully updated

Errors:
- 400 if binderIds empty or invalid category
- 404 if target category does not exist

**Section sources**
- [server.ts:2089-2159](file://server.ts#L2089-L2159)
- [api.ts:338-346](file://src/lib/api.ts#L338-L346)

### Bulk Loan Creation (POST /api/binders/bulk-loan)
**New** Creates loans for multiple binders in a transaction. Sets binders to borrowed status with the specified borrower, department, and due date. Clears location assignments and creates appropriate circulation log entries.

Request body:
- binderIds: array of positive integers
- borrower: string; required
- department: string; optional
- dueDate: string; optional
- notes: string; defaults to "Bulk loan creation"

Validation:
- At least one binder ID required
- Borrower name required

Response:
- updatedCount: number of binders successfully updated

Errors:
- 400 if binderIds empty or borrower missing

**Section sources**
- [server.ts:2162-2205](file://server.ts#L2162-L2205)
- [api.ts:348-356](file://src/lib/api.ts#L348-L356)

### OCR Cover Processing (POST /api/engine/process)
Processes a base64-encoded cover image via the OCR engine. Returns extracted fields, suggested category prefix, confidence, metadata schema, and engine run details.

Request body:
- imageBase64: string
- mimeType: string (image/jpeg, image/png, image/webp)

Response:
- title, unitCode, seriesCode, dateCoverage, volumeInfo
- suggestedCategoryPrefix, matchedCategoryId
- rawCoverText, confidence, confidenceReason
- documentType, schemaVersion, typeConfidence
- metadata, metadataSchema
- reviewReasons, fieldEvidence, fieldScores, lines, engine, engineRunId

Errors:
- 400 for invalid input
- 502 for engine communication issues
- 504 for timeouts

**Section sources**
- [server.ts:764-956](file://server.ts#L764-L956)
- [api.ts:185-190](file://src/lib/api.ts#L185-L190)

### Common Use Cases

#### Batch Binder Creation with OCR
- Step 1: Call POST /api/engine/process with imageBase64 and mimeType to extract fields.
- Step 2: Optionally call POST /api/binders/check-duplicates with staged items.
- Step 3: Call POST /api/binders/batch with items including OCR results and optional preassigned sticker codes/tokens.

```mermaid
sequenceDiagram
participant UI as "Scanner UI"
participant API as "Server"
participant OCR as "Engine"
participant DB as "Database"
UI->>API : POST /api/engine/process {imageBase64, mimeType}
API->>OCR : Process image
OCR-->>API : OCR result
API-->>UI : OCR extraction result
UI->>API : POST /api/binders/check-duplicates {items}
API-->>UI : {matches}
UI->>API : POST /api/binders/batch {items, operatorName}
API->>DB : Insert binders + logs
API-->>UI : {count, binders}
```

**Diagram sources**
- [server.ts:764-956](file://server.ts#L764-L956)
- [server.ts:1234-1403](file://server.ts#L1234-L1403)
- [server.ts:1405-1522](file://server.ts#L1405-L1522)

#### Searching Binders by QR Code or Title
- For QR lookup: GET /api/binders/by-qr/:token
- For title search: GET /api/binders?search=<title substring>

```mermaid
flowchart TD
Start(["Search Request"]) --> Mode{"QR or Title?"}
Mode --> |QR| QrLookup["GET /api/binders/by-qr/:token"]
Mode --> |Title| SearchList["GET /api/binders?search=<title>"]
QrLookup --> Result["Binder + Logs"]
SearchList --> Result
```

**Diagram sources**
- [server.ts:1036-1083](file://server.ts#L1036-L1083)
- [server.ts:958-1034](file://server.ts#L958-L1034)

#### Updating Binder Locations
- Update home location: PATCH /api/binders/:id with homeLocationId
- Relocate current location: POST /api/binders/:id/circulate with action=relocated and targetLocationId
- Bulk relocate: POST /api/binders/bulk-relocate with binderIds and targetLocationId

**Section sources**
- [server.ts:1524-1571](file://server.ts#L1524-L1571)
- [server.ts:1708-1807](file://server.ts#L1708-L1807)
- [server.ts:1809-1851](file://server.ts#L1809-L1851)

#### Managing Circulation Status
- Borrow or pull out: POST /api/binders/:id/circulate with action=borrowed or pulled_out, actorName, optional department and dueDate
- Return: POST /api/binders/:id/circulate with action=returned and targetLocationId
- Mark missing: POST /api/binders/:id/circulate with action=marked_missing

**Section sources**
- [server.ts:1708-1807](file://server.ts#L1708-L1807)

#### Bulk Operations Workflow
- Bulk status change: POST /api/binders/bulk-status with binderIds and target status
- Bulk category reassignment: POST /api/binders/bulk-category with binderIds and categoryId
- Bulk loan creation: POST /api/binders/bulk-loan with binderIds and borrower information

```mermaid
flowchart TD
Selection["Select Multiple Binders"] --> Operation{"Operation Type?"}
Operation --> |Status| StatusOp["POST /api/binders/bulk-status"]
Operation --> |Category| CategoryOp["POST /api/binders/bulk-category"]
Operation --> |Loan| LoanOp["POST /api/binders/bulk-loan"]
StatusOp --> Validation["Validate Input"]
CategoryOp --> Validation
LoanOp --> Validation
Validation --> Transaction["Execute Transaction"]
Transaction --> Response["Return updatedCount"]
```

**Diagram sources**
- [server.ts:1968-2305](file://server.ts#L1968-L2305)

## Dependency Analysis
Binder endpoints depend on:
- SQLite tables: binders, locations, categories, circulation_logs, reserved_stickers, ocr_document_schemas, engine_runs, field_corrections
- OCR engine for cover processing
- Client API library for typed requests

```mermaid
graph LR
Binders["binders"]
Locations["locations"]
Categories["categories"]
Logs["circulation_logs"]
Stickers["reserved_stickers"]
Schemas["ocr_document_schemas"]
Runs["engine_runs"]
Corrections["field_corrections"]
Binders --> Logs
Binders --> Locations
Binders --> Categories
Binders --> Schemas
Binders --> Runs
Binders --> Corrections
Stickers --> Binders
```

**Diagram sources**
- [server.ts:244-262](file://server.ts#L244-L262)
- [server.ts:1405-1522](file://server.ts#L1405-L1522)
- [server.ts:1708-1807](file://server.ts#L1708-L1807)
- [server.ts:1968-2305](file://server.ts#L1968-L2305)

**Section sources**
- [server.ts:244-262](file://server.ts#L244-L262)
- [server.ts:1405-1522](file://server.ts#L1405-L1522)
- [server.ts:1708-1807](file://server.ts#L1708-L1807)
- [server.ts:1968-2305](file://server.ts#L1968-L2305)

## Performance Considerations
- Batch operations use transactions to ensure consistency and reduce round-trips.
- Duplicate checks are limited to 500 items to prevent large payloads.
- OCR processing has configurable timeouts and concurrency settings.
- Sorting and filtering use indexed columns where possible; avoid overly broad LIKE patterns on large datasets.
- Cover images are stored on disk and served via a safe path handler.
- **New**: Bulk operations process multiple binders in single transactions for optimal performance.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common errors and resolutions:
- Invalid binder ID: Ensure id is a positive integer.
- Binder not found: Verify existence before update/delete/circulate.
- Invalid circulation action: Use allowed actions only.
- Missing actor name: Required for pulled_out/borrowed.
- Target location required: Provide targetLocationId for returned/relocated.
- Metadata validation failed: Ensure keys, types, required fields, and options conform to the active schema.
- OCR engine timeout: Increase ENGINE_REQUEST_TIMEOUT_MS or retry after transient failures.
- Duplicate preassigned sticker: Choose unused binder_code or qr_token.
- **New**: Bulk operation validation errors: Ensure binderIds array is not empty and all required fields are provided.
- **New**: Status-specific validation: Borrower name required when setting status to "borrowed".
- **New**: Category validation: Ensure target category exists before bulk reassignment.

**Section sources**
- [server.ts:1524-1571](file://server.ts#L1524-L1571)
- [server.ts:1708-1807](file://server.ts#L1708-L1807)
- [server.ts:764-956](file://server.ts#L764-L956)
- [server.ts:1968-2305](file://server.ts#L1968-L2305)

## Conclusion
The binder management API provides robust CRUD operations, OCR-assisted creation, flexible filtering and search, circulation lifecycle management, batch utilities, and comprehensive bulk operations for status changes, category reassignment, and loan management. Validation and error handling ensure data integrity, while transactions and limits protect performance. Use the documented endpoints and parameters to implement scanning workflows, registry queries, operational tasks, and bulk administrative operations efficiently.

[No sources needed since this section summarizes without analyzing specific files]

## Appendices

### Authentication Requirements
- Training-related endpoints require x-training-token header and return 403 if invalid or 503 if disabled.
- Binder endpoints do not require tokens; authorization is handled at the application level.

**Section sources**
- [server.ts:437-451](file://server.ts#L437-L451)

### Error Response Format
Most endpoints return JSON with an error field describing the issue. Status codes indicate validation (400), not found (404), forbidden (403), conflict (409), client/server errors (5xx).

**Section sources**
- [server.ts:958-1034](file://server.ts#L958-L1034)
- [server.ts:1405-1522](file://server.ts#L1405-L1522)
- [server.ts:1524-1571](file://server.ts#L1524-L1571)
- [server.ts:1693-1706](file://server.ts#L1693-L1706)
- [server.ts:1708-1807](file://server.ts#L1708-L1807)
- [server.ts:1968-2305](file://server.ts#L1968-L2305)