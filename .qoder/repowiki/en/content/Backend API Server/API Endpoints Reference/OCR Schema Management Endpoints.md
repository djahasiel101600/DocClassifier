# OCR Schema Management Endpoints

<cite>
**Referenced Files in This Document**
- [server.ts](file://server.ts)
- [002-ocr-document-schemas.ts](file://migrations/002-ocr-document-schemas.ts)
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
This document provides detailed API documentation for OCR schema management endpoints that allow listing, creating, and updating OCR metadata schemas used to extract structured fields from scanned documents. It covers authentication using the x-training-token header, field validation rules, supported field types, schema versioning behavior, and the complete schema object structure including display names, descriptions, detection keywords, and field definitions.

## Project Structure
The OCR schema management functionality is implemented in the Express server and persisted in a SQLite database via migrations. The TypeScript type definitions describe the schema contract consumed by both the server and UI.

```mermaid
graph TB
subgraph "Server"
S["Express routes<br/>GET /api/ocr/schemas<br/>POST /api/ocr/schemas<br/>PUT /api/ocr/schemas/:documentType"]
V["Validation<br/>validateOcrSchemaInput()"]
A["Auth<br/>authorizeOcrTraining()"]
end
subgraph "Database"
DB["SQLite: ocr_document_schemas"]
end
subgraph "Types"
T["OcrDocumentSchema<br/>OcrMetadataField"]
end
S --> A
S --> V
S --> DB
S --> T
```

**Diagram sources**
- [server.ts:306-327](file://server.ts#L306-L327)
- [server.ts:333-435](file://server.ts#L333-L435)
- [server.ts:437-451](file://server.ts#L437-L451)
- [server.ts:595-679](file://server.ts#L595-L679)
- [002-ocr-document-schemas.ts:12-45](file://migrations/002-ocr-document-schemas.ts#L12-L45)
- [types.ts:68-87](file://src/types.ts#L68-L87)

**Section sources**
- [server.ts:306-327](file://server.ts#L306-L327)
- [server.ts:333-435](file://server.ts#L333-L435)
- [server.ts:437-451](file://server.ts#L437-L451)
- [server.ts:595-679](file://server.ts#L595-L679)
- [002-ocr-document-schemas.ts:12-45](file://migrations/002-ocr-document-schemas.ts#L12-L45)
- [types.ts:68-87](file://src/types.ts#L68-L87)

## Core Components
- GET /api/ocr/schemas: Returns all active OCR schemas with their latest versions.
- POST /api/ocr/schemas: Creates a new schema for a custom document type with full validation.
- PUT /api/ocr/schemas/:documentType: Updates an existing schema by incrementing its version atomically.

Authentication:
- All write endpoints require the x-training-token header matching the server’s OCR_TRAINING_TOKEN environment variable. If not configured, endpoints return 503.

Data model:
- OcrDocumentSchema includes documentType, schemaVersion, displayName, description, detectionKeywords, fields, and builtIn flag.
- OcrMetadataField includes key, label, type (text, date, number, boolean, select), required, helpText, and options.

Persistence:
- The ocr_document_schemas table stores document_type, schema_version, display_name, description, detection_keywords_json, fields_json, is_active, and created_at. An index ensures only one active schema per document_type.

**Section sources**
- [server.ts:306-327](file://server.ts#L306-L327)
- [server.ts:333-435](file://server.ts#L333-L435)
- [server.ts:437-451](file://server.ts#L437-L451)
- [server.ts:595-679](file://server.ts#L595-L679)
- [002-ocr-document-schemas.ts:12-45](file://migrations/002-ocr-document-schemas.ts#L12-L45)
- [types.ts:68-87](file://src/types.ts#L68-L87)

## Architecture Overview
The OCR schema management layer sits between clients and the SQLite store. Requests are authenticated, validated, and then persisted. Responses map internal rows to the public schema contract.

```mermaid
sequenceDiagram
participant Client as "Client"
participant Server as "Express Server"
participant Auth as "authorizeOcrTraining()"
participant Validator as "validateOcrSchemaInput()"
participant DB as "SQLite : ocr_document_schemas"
Client->>Server : "GET /api/ocr/schemas"
Server-->>Client : "{ schemas : [...] }"
Client->>Server : "POST /api/ocr/schemas"
Server->>Auth : "Check x-training-token"
Auth-->>Server : "OK or 403/503"
Server->>Validator : "Validate body"
Validator-->>Server : "Normalized schema"
Server->>DB : "INSERT (version=1)"
DB-->>Server : "Row"
Server-->>Client : "201 + mapped schema"
Client->>Server : "PUT /api/ocr/schemas/ : documentType"
Server->>Auth : "Check x-training-token"
Auth-->>Server : "OK or 403/503"
Server->>Validator : "Validate body"
Validator-->>Server : "Normalized schema"
Server->>DB : "Deactivate current + INSERT next version"
DB-->>Server : "New row"
Server-->>Client : "200 + mapped schema"
```

**Diagram sources**
- [server.ts:437-451](file://server.ts#L437-L451)
- [server.ts:333-435](file://server.ts#L333-L435)
- [server.ts:595-679](file://server.ts#L595-L679)
- [002-ocr-document-schemas.ts:12-45](file://migrations/002-ocr-document-schemas.ts#L12-L45)

## Detailed Component Analysis

### GET /api/ocr/schemas
- Purpose: List all active OCR schemas sorted by display name.
- Authentication: Not required for read access.
- Response: { schemas: OcrDocumentSchema[] }
- Behavior: Queries only rows where is_active = 1 and maps them to the public schema shape.

Example response shape:
- Each item includes documentType, schemaVersion, displayName, description, detectionKeywords, fields, and builtIn.

**Section sources**
- [server.ts:306-327](file://server.ts#L306-L327)
- [server.ts:595-597](file://server.ts#L595-L597)

### POST /api/ocr/schemas
- Purpose: Create a new schema for a custom document type.
- Authentication: Requires x-training-token header; otherwise returns 403 or 503 if token is not configured.
- Validation: Enforces document type format, display name length, description length, detection keyword constraints, and field definitions.
- Conflict handling: Returns 409 if an active schema already exists for the same documentType.
- Persistence: Inserts a new row with schema_version = 1.
- Response: 201 Created with the mapped schema.

Key validation rules:
- documentType must match uppercase identifier pattern and cannot be UNKNOWN.
- displayName must be non-empty and ≤ 100 characters.
- description must be ≤ 500 characters.
- detectionKeywords: array of up to 30 strings, each non-empty and ≤ 100 characters. Custom document types require at least one keyword; built-in types reject overrides.
- fields: array of up to 50 field objects.
- Field-level rules:
  - key: lowercase letters/digits/underscores, starts with letter, max 40 chars, unique within schema, not reserved.
  - label: non-empty string, max 80 chars.
  - type: one of text, date, number, boolean, select.
  - required: boolean.
  - helpText: string, max 300 chars.
  - options: array of up to 40 strings; only allowed for select type; each option non-empty and ≤ 80 chars.

Error responses:
- 400 Bad Request with error message on validation failure.
- 403 Forbidden if token missing or invalid.
- 503 Service Unavailable if OCR training is disabled due to missing environment configuration.
- 409 Conflict if an active schema for documentType already exists.

**Section sources**
- [server.ts:333-435](file://server.ts#L333-L435)
- [server.ts:437-451](file://server.ts#L437-L451)
- [server.ts:599-634](file://server.ts#L599-L634)

### PUT /api/ocr/schemas/:documentType
- Purpose: Update an existing schema by creating a new version and deactivating the previous active version.
- Authentication: Requires x-training-token header; otherwise returns 403 or 503 if token is not configured.
- Versioning: Reads current active schema version, increments it, deactivates the old row, and inserts a new row with the incremented version inside a transaction.
- Not found: Returns 404 if no active schema exists for the given documentType.
- Validation: Same rules as POST.
- Response: 200 OK with the newly created active schema.

Versioning behavior:
- Atomic update ensures exactly one active schema per document_type at any time.
- Previous versions remain in storage but are inactive.

**Section sources**
- [server.ts:333-435](file://server.ts#L333-L435)
- [server.ts:437-451](file://server.ts#L437-L451)
- [server.ts:636-679](file://server.ts#L636-L679)
- [002-ocr-document-schemas.ts:12-45](file://migrations/002-ocr-document-schemas.ts#L12-L45)

### Data Model and Validation Flow

```mermaid
flowchart TD
Start(["Request Received"]) --> Auth["Authenticate via x-training-token"]
Auth --> |Valid| Validate["Validate schema input"]
Auth --> |Invalid| ErrAuth["Return 403 or 503"]
Validate --> DocType{"documentType valid?"}
DocType --> |No| ErrDoc["Return 400 with error"]
DocType --> |Yes| Fields["Validate fields array"]
Fields --> FieldRules{"All field rules pass?"}
FieldRules --> |No| ErrField["Return 400 with field-specific error"]
FieldRules --> |Yes| Persist["Persist schema"]
Persist --> Create{"POST create?"}
Create --> |Yes| InsertV1["Insert with version=1"]
Create --> |No| Update["Deactivate current + Insert next version"]
InsertV1 --> RespCreate["Return 201 + mapped schema"]
Update --> RespUpdate["Return 200 + mapped schema"]
```

**Diagram sources**
- [server.ts:333-435](file://server.ts#L333-L435)
- [server.ts:599-679](file://server.ts#L599-L679)

### Class Diagram: Schema Types

```mermaid
classDiagram
class OcrMetadataField {
+string key
+string label
+string type
+boolean required
+string helpText
+string[] options
}
class OcrDocumentSchema {
+string documentType
+number schemaVersion
+string displayName
+string description
+string[] detectionKeywords
+OcrMetadataField[] fields
+boolean builtIn
}
OcrDocumentSchema --> OcrMetadataField : "contains"
```

**Diagram sources**
- [types.ts:68-87](file://src/types.ts#L68-L87)

## Dependency Analysis
- The server depends on:
  - Environment variables: OCR_TRAINING_TOKEN for authorization.
  - SQLite database: ocr_document_schemas table defined by migration.
  - Type definitions: OcrDocumentSchema and OcrMetadataField for consistent contracts.

```mermaid
graph TB
Env["Environment: OCR_TRAINING_TOKEN"] --> Auth["authorizeOcrTraining()"]
Types["types.ts: OcrDocumentSchema, OcrMetadataField"] --> Server["server.ts routes"]
Migration["002-ocr-document-schemas.ts"] --> DB["SQLite: ocr_document_schemas"]
Server --> DB
Server --> Types
Auth --> Server
```

**Diagram sources**
- [server.ts:437-451](file://server.ts#L437-L451)
- [server.ts:306-327](file://server.ts#L306-L327)
- [002-ocr-document-schemas.ts:12-45](file://migrations/002-ocr-document-schemas.ts#L12-L45)
- [types.ts:68-87](file://src/types.ts#L68-L87)

**Section sources**
- [server.ts:437-451](file://server.ts#L437-L451)
- [server.ts:306-327](file://server.ts#L306-L327)
- [002-ocr-document-schemas.ts:12-45](file://migrations/002-ocr-document-schemas.ts#L12-L45)
- [types.ts:68-87](file://src/types.ts#L68-L87)

## Performance Considerations
- Database queries are simple and indexed on document_type and is_active, minimizing lookup cost for active schemas.
- PUT operations use transactions to ensure atomicity when deactivating the current schema and inserting the next version.
- Input validation occurs before database writes to avoid unnecessary I/O on malformed requests.
- JSON payloads are parsed and validated early; large payloads should be kept reasonable to avoid memory pressure.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common errors and resolutions:
- 403 Forbidden: Missing or invalid x-training-token header. Ensure the client sends the correct token and the server has OCR_TRAINING_TOKEN configured.
- 503 Service Unavailable: OCR training changes are disabled because OCR_TRAINING_TOKEN is not set on the server. Configure the environment variable to enable schema management.
- 400 Bad Request: Validation failures such as invalid documentType, excessive lengths, unsupported field types, duplicate keys, or invalid options. Review the specific error message returned in the response body.
- 404 Not Found: No active schema exists for the requested documentType when calling PUT.
- 409 Conflict: Attempted to create a schema for a documentType that already has an active schema. Use PUT to update the existing schema instead.

**Section sources**
- [server.ts:437-451](file://server.ts#L437-L451)
- [server.ts:599-679](file://server.ts#L599-L679)

## Conclusion
The OCR schema management endpoints provide a secure, validated, and versioned mechanism for defining and evolving metadata extraction schemas. Clients must authenticate write operations with the x-training-token header, adhere to strict validation rules for document types and field definitions, and leverage versioning to evolve schemas safely. The system persists schemas in SQLite with clear active/inactive semantics and exposes a consistent contract through OcrDocumentSchema and OcrMetadataField types.

[No sources needed since this section summarizes without analyzing specific files]