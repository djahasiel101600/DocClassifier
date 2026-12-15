# OCR Document Schemas

<cite>
**Referenced Files in This Document**
- [schema.py](file://engine/schema.py)
- [002-ocr-document-schemas.ts](file://migrations/002-ocr-document-schemas.ts)
- [dataset.py](file://engine/dataset.py)
- [extract.py](file://engine/extract.py)
- [api.py](file://engine/api.py)
- [server.ts](file://server.ts)
- [pipeline.py](file://engine/pipeline.py)
- [normalize.py](file://engine/normalize.py)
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
This document explains the OCR document schema system that stores flexible field definitions for different document types. It covers how schemas enable dynamic field extraction, validation rules, and type-specific processing. It also documents the relationship between OCR schemas and binder records, field mapping strategies, and extensibility patterns for new document types. Examples describe how schema definitions influence data extraction workflows and what happens when a cover is scanned.

## Project Structure
The OCR schema system spans several layers:
- Database migrations define the schema table and binders columns.
- The Express server exposes endpoints to list, create, and update schemas, and validates metadata against stored schemas.
- The Python engine receives schemas as part of image processing, classifies the document, extracts fixed fields, and returns metadata fields defined by the active schema.
- TypeScript types define the contract for metadata fields and results consumed by the UI.

```mermaid
graph TB
subgraph "Server (Express)"
S_API["server.ts<br/>Schema CRUD + process bridge"]
S_TYPES["src/types.ts<br/>OcrMetadataField / OcrDocumentSchema"]
end
subgraph "Engine (Python FastAPI)"
E_API["engine/api.py<br/>/process accepts schemas_json"]
E_PIPE["engine/pipeline.py<br/>classify -> extract -> build_result"]
E_SCHEMA["engine/schema.py<br/>DocumentResult contract"]
E_EXTRACT["engine/extract.py<br/>Fixed-field extraction"]
E_NORMALIZE["engine/normalize.py<br/>Lexicon & spacing helpers"]
E_DATASET["engine/dataset.py<br/>Corpus & lexicon rebuild"]
end
subgraph "Database"
DB_MIG["migrations/002-ocr-document-schemas.ts<br/>ocr_document_schemas + binders columns"]
end
S_API --> DB_MIG
S_API --> E_API
E_API --> E_PIPE
E_PIPE --> E_SCHEMA
E_PIPE --> E_EXTRACT
E_EXTRACT --> E_NORMALIZE
E_DATASET --> E_NORMALIZE
S_TYPES --> S_API
```

**Diagram sources**
- [server.ts:595-679](file://server.ts#L595-L679)
- [server.ts:803-810](file://server.ts#L803-L810)
- [server.ts:848-861](file://server.ts#L848-L861)
- [api.py:59-90](file://engine/api.py#L59-L90)
- [pipeline.py:62-163](file://engine/pipeline.py#L62-L163)
- [schema.py:40-72](file://engine/schema.py#L40-L72)
- [extract.py:141-163](file://engine/extract.py#L141-L163)
- [normalize.py:120-163](file://engine/normalize.py#L120-L163)
- [002-ocr-document-schemas.ts:12-45](file://migrations/002-ocr-document-schemas.ts#L12-L45)

**Section sources**
- [002-ocr-document-schemas.ts:12-45](file://migrations/002-ocr-document-schemas.ts#L12-L45)
- [server.ts:595-679](file://server.ts#L595-L679)
- [api.py:59-90](file://engine/api.py#L59-L90)
- [pipeline.py:62-163](file://engine/pipeline.py#L62-L163)
- [schema.py:40-72](file://engine/schema.py#L40-L72)
- [extract.py:141-163](file://engine/extract.py#L141-L163)
- [normalize.py:120-163](file://engine/normalize.py#L120-L163)
- [types.ts:68-87](file://src/types.ts#L68-L87)

## Core Components
- Schema storage and versioning: A SQLite table stores per-document-type schema versions with display name, description, detection keywords, and JSON field definitions. Binders link to a specific schema version via document_type and schema_version.
- Server-side schema API: Endpoints list active schemas, create new ones, and update them atomically by incrementing schema_version. Input validation enforces key naming, reserved keys, allowed types, required flags, help text length, options, and built-in vs custom keyword rules.
- Engine pipeline integration: The engine receives schemas as JSON, classifies the document, selects the matching schema, and prepares an empty metadata map keyed by field keys. Fixed fields are extracted by rule-based logic; metadata fields remain empty until filled by downstream processes or clerks.
- Metadata validation on save: When saving binder metadata, the server validates values against the active schema’s field definitions, including required checks, select options, boolean constraints, and numeric parsing.

**Section sources**
- [002-ocr-document-schemas.ts:12-45](file://migrations/002-ocr-document-schemas.ts#L12-L45)
- [server.ts:333-435](file://server.ts#L333-L435)
- [server.ts:453-508](file://server.ts#L453-L508)
- [server.ts:595-679](file://server.ts#L595-L679)
- [pipeline.py:88-163](file://engine/pipeline.py#L88-L163)
- [schema.py:40-72](file://engine/schema.py#L40-L72)

## Architecture Overview
The OCR schema system connects the database, server, and engine into a cohesive workflow:

```mermaid
sequenceDiagram
participant Client as "Client"
participant Server as "server.ts"
participant DB as "SQLite"
participant EngineAPI as "engine/api.py"
participant Pipeline as "engine/pipeline.py"
participant Extractor as "engine/extract.py"
participant Normalizer as "engine/normalize.py"
Client->>Server : POST /api/engine/process (imageBase64)
Server->>DB : SELECT active ocr_document_schemas
Server->>EngineAPI : POST /process (file + schemas_json)
EngineAPI->>Pipeline : process_image(image_bytes, document_schemas)
Pipeline->>Pipeline : classify(lineset, document_schemas)
Pipeline->>Extractor : read_fields(lineset, document_type)
Extractor->>Normalizer : respace_value(...)
Normalizer-->>Extractor : spaced value + certainty
Extractor-->>Pipeline : Extraction(fields, evidence)
Pipeline-->>EngineAPI : DocumentResult payload
EngineAPI-->>Server : JSON result
Server->>DB : INSERT engine_runs + return mapped result
```

**Diagram sources**
- [server.ts:765-956](file://server.ts#L765-L956)
- [server.ts:803-810](file://server.ts#L803-L810)
- [server.ts:848-861](file://server.ts#L848-L861)
- [api.py:59-90](file://engine/api.py#L59-L90)
- [pipeline.py:62-163](file://engine/pipeline.py#L62-L163)
- [extract.py:141-163](file://engine/extract.py#L141-L163)
- [normalize.py:120-163](file://engine/normalize.py#L120-L163)

## Detailed Component Analysis

### Database Schema and Migration
- The migration adds document_type, schema_version, and metadata_json columns to binders.
- The ocr_document_schemas table stores:
  - document_type: identifier for the document type
  - schema_version: positive integer version
  - display_name and description: human-readable metadata
  - detection_keywords_json: array of strings used for classification hints
  - fields_json: array of field definitions
  - is_active: flag for the current version
  - created_at: timestamp
- Unique index ensures only one active schema per document_type.
- Built-in document types are seeded with display names.

```mermaid
erDiagram
BINDERS {
int id PK
text binder_code UK
text qr_token UK
text title
text unit_code
text series_code
text date_coverage
text volume_info
text ocr_raw_text
text cover_image_path
int category_id FK
int location_id FK
int home_location_id FK
text document_type
int schema_version
text metadata_json
}
OCR_DOCUMENT_SCHEMAS {
text document_type
int schema_version
text display_name
text description
text detection_keywords_json
text fields_json
int is_active
text created_at
}
BINDERS ||--o{ OCR_DOCUMENT_SCHEMAS : "links via document_type + schema_version"
```

**Diagram sources**
- [002-ocr-document-schemas.ts:12-45](file://migrations/002-ocr-document-schemas.ts#L12-L45)

**Section sources**
- [002-ocr-document-schemas.ts:12-45](file://migrations/002-ocr-document-schemas.ts#L12-L45)

### Server-Side Schema Management
- GET /api/ocr/schemas returns all active schemas with parsed fields and detection keywords.
- POST /api/ocr/schemas creates a new schema for a document_type at version 1 if none exists.
- PUT /api/ocr/schemas/:documentType increments the version atomically, deactivating the previous active schema.
- Validation enforces:
  - document_type format and reserved UNKNOWN
  - displayName and description lengths
  - up to 30 detection keywords, each non-empty and ≤100 characters
  - custom document types require at least one detection keyword; built-ins cannot override keywords
  - up to 50 metadata fields per schema
  - field key must be lowercase alphanumeric with underscores, start with a letter, ≤40 chars
  - reserved keys cannot be reused
  - label required and ≤80 chars
  - type must be one of text, date, number, boolean, select
  - required must be boolean
  - helpText ≤300 chars
  - options array ≤40 entries; only select fields can have options; select options must be non-empty strings ≤80 chars

```mermaid
flowchart TD
Start(["POST /api/ocr/schemas"]) --> ValidateDocType["Validate document_type"]
ValidateDocType --> ValidateBody["Validate body shape"]
ValidateBody --> ValidateDisplayName["Validate displayName length"]
ValidateDisplayName --> ValidateDescription["Validate description length"]
ValidateDescription --> ValidateKeywords["Validate detection keywords"]
ValidateKeywords --> CheckBuiltIn{"Built-in?"}
CheckBuiltIn --> |Yes| RejectKeywords["Reject keywords override"]
CheckBuiltIn --> |No| RequireKeyword["Require ≥1 keyword"]
RequireKeyword --> ValidateFields["Validate fields array"]
RejectKeywords --> ValidateFields
ValidateFields --> ValidateKeys["Validate keys, labels, types, required, helpText, options"]
ValidateKeys --> Insert["Insert schema at version 1"]
Insert --> Return["Return mapped schema"]
```

**Diagram sources**
- [server.ts:333-435](file://server.ts#L333-L435)
- [server.ts:595-634](file://server.ts#L595-L634)

**Section sources**
- [server.ts:333-435](file://server.ts#L333-L435)
- [server.ts:595-634](file://server.ts#L595-L634)

### Engine Integration and Dynamic Field Handling
- The engine’s HTTP endpoint accepts an optional schemas_json form field containing the active schemas list.
- The pipeline classifies the document using the provided schemas, then selects the matching schema by documentType.
- The pipeline builds an empty metadata map keyed by field keys from the matched schema.
- The response includes metadataSchema so the client knows which fields are expected.
- The DocumentResult Pydantic model forbids extra computed fields, ensuring strict output contracts.

```mermaid
sequenceDiagram
participant API as "engine/api.py"
participant PIPE as "engine/pipeline.py"
participant CLASS as "engine/classify.py"
participant EX as "engine/extract.py"
participant SCHEMA as "engine/schema.py"
API->>PIPE : process_image(image_bytes, document_schemas)
PIPE->>CLASS : classify(lineset, document_schemas)
CLASS-->>PIPE : document_type, confidence, line_ids
PIPE->>PIPE : match schema by documentType
PIPE->>EX : read_fields(lineset, document_type)
EX-->>PIPE : fields + evidence
PIPE->>SCHEMA : validate payload as DocumentResult
SCHEMA-->>PIPE : validated result
PIPE-->>API : payload with metadataSchema
```

**Diagram sources**
- [api.py:59-90](file://engine/api.py#L59-L90)
- [pipeline.py:62-163](file://engine/pipeline.py#L62-L163)
- [schema.py:40-72](file://engine/schema.py#L40-L72)

**Section sources**
- [api.py:59-90](file://engine/api.py#L59-L90)
- [pipeline.py:88-163](file://engine/pipeline.py#L88-L163)
- [schema.py:40-72](file://engine/schema.py#L40-L72)

### Fixed Field Extraction Rules
- The extractor defines fixed fields: title, unitCode, seriesCode, dateCoverage, volumeInfo.
- It uses regex patterns and geometry-aware label adjacency to find values.
- Re-spacing uses a lexicon to split fused capital runs and marks uncertainty when segmentation fails.
- Evidence tracks which lines contributed to each field, enabling review panels to show provenance.

```mermaid
flowchart TD
Entry(["read_fields(lineset, document_type)"]) --> FoldDigits["fold_digits(text)"]
FoldDigits --> LoadLexicon["load_lexicon()"]
LoadLexicon --> ReadDate["_read_date(...)"]
ReadDate --> ReadSeries["_read_series(...)"]
ReadSeries --> ReadUnit["_read_unit(...)"]
ReadUnit --> ReadTitle["_read_title(...)"]
ReadTitle --> VolumeInfo["_volume_info(...)"]
VolumeInfo --> RecordEvidence["record(field, rule, lineIds)"]
RecordEvidence --> UncertaintyCheck["check low score lines"]
UncertaintyCheck --> Exit(["Extraction(fields, evidence, uncertain_spacing)"])
```

**Diagram sources**
- [extract.py:141-163](file://engine/extract.py#L141-L163)
- [extract.py:169-317](file://engine/extract.py#L169-L317)
- [extract.py:343-449](file://engine/extract.py#L343-L449)
- [normalize.py:120-163](file://engine/normalize.py#L120-L163)

**Section sources**
- [extract.py:141-163](file://engine/extract.py#L141-L163)
- [extract.py:169-317](file://engine/extract.py#L169-L317)
- [extract.py:343-449](file://engine/extract.py#L343-L449)
- [normalize.py:120-163](file://engine/normalize.py#L120-L163)

### Binder Metadata Validation Against Schema
- When saving binder metadata, the server looks up the schema by document_type and schema_version.
- It validates:
  - All keys exist in the schema
  - Values are strings ≤2000 characters
  - Required fields are non-empty
  - Select fields use configured options
  - Boolean fields are Yes/No
  - Number fields parse as numbers
- The metadata is normalized to include all schema-defined keys, defaulting to empty strings.

```mermaid
flowchart TD
Start(["validateBinderMetadata(documentType, schemaVersion, metadata)"]) --> Lookup["SELECT fields_json WHERE document_type AND schema_version"]
Lookup --> Found{"Schema found?"}
Found --> |No| Error["Throw error: schema no longer exists"]
Found --> |Yes| ParseFields["Parse fields_json"]
ParseFields --> ValidateKeys["Validate keys present and string ≤2000"]
ValidateKeys --> ValidateRequired["Check required fields non-empty"]
ValidateRequired --> ValidateSelect["Check select options"]
ValidateSelect --> ValidateBoolean["Check boolean Yes/No"]
ValidateBoolean --> ValidateNumber["Check number parsing"]
ValidateNumber --> Normalize["Normalize metadata to schema keys"]
Normalize --> Return(["{documentType, schemaVersion, metadataJson}"])
```

**Diagram sources**
- [server.ts:453-508](file://server.ts#L453-L508)

**Section sources**
- [server.ts:453-508](file://server.ts#L453-L508)

### Extensibility Patterns for New Document Types
- Add a new document type by creating a schema with unique document_type and version 1.
- Provide detection keywords for custom types; built-in types cannot override keywords.
- Define metadata fields with stable keys, labels, types, required flags, helpText, and options where applicable.
- The server will accept updates by incrementing schema_version atomically.
- The engine pipeline matches the detected document_type to the provided schema and includes metadataSchema in the response.

```mermaid
classDiagram
class OcrMetadataField {
+string key
+string label
+OcrMetadataFieldType type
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
OcrDocumentSchema "1" --> "*" OcrMetadataField : "contains"
```

**Diagram sources**
- [types.ts:68-87](file://src/types.ts#L68-L87)

**Section sources**
- [types.ts:68-87](file://src/types.ts#L68-L87)
- [server.ts:333-435](file://server.ts#L333-L435)
- [pipeline.py:88-163](file://engine/pipeline.py#L88-L163)

## Dependency Analysis
- The server depends on the migration to create tables and seed built-in schemas.
- The server calls the engine’s /process endpoint, passing active schemas as JSON.
- The engine pipeline depends on classify, extract, normalize, and schema models.
- The dataset module supports lexicon rebuilding from corrections, improving re-spacing accuracy over time.

```mermaid
graph TB
MIG["002-ocr-document-schemas.ts"] --> SERVER["server.ts"]
SERVER --> ENGINE_API["engine/api.py"]
ENGINE_API --> PIPELINE["engine/pipeline.py"]
PIPELINE --> EXTRACT["engine/extract.py"]
EXTRACT --> NORMALIZE["engine/normalize.py"]
DATASET["engine/dataset.py"] --> NORMALIZE
```

**Diagram sources**
- [002-ocr-document-schemas.ts:12-45](file://migrations/002-ocr-document-schemas.ts#L12-L45)
- [server.ts:595-679](file://server.ts#L595-L679)
- [api.py:59-90](file://engine/api.py#L59-L90)
- [pipeline.py:62-163](file://engine/pipeline.py#L62-L163)
- [extract.py:141-163](file://engine/extract.py#L141-L163)
- [normalize.py:120-163](file://engine/normalize.py#L120-L163)
- [dataset.py:97-137](file://engine/dataset.py#L97-L137)

**Section sources**
- [002-ocr-document-schemas.ts:12-45](file://migrations/002-ocr-document-schemas.ts#L12-L45)
- [server.ts:595-679](file://server.ts#L595-L679)
- [api.py:59-90](file://engine/api.py#L59-L90)
- [pipeline.py:62-163](file://engine/pipeline.py#L62-L163)
- [extract.py:141-163](file://engine/extract.py#L141-L163)
- [normalize.py:120-163](file://engine/normalize.py#L120-L163)
- [dataset.py:97-137](file://engine/dataset.py#L97-L137)

## Performance Considerations
- The engine caps uploaded images and schemas payload size to prevent resource exhaustion.
- Lexicon loading is cached to avoid repeated file reads during extraction.
- The pipeline performs a single inference pass and deterministic extraction, minimizing latency.
- Metadata schema validation occurs on the server side before persistence, reducing costly retries.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
- Invalid schema input: Ensure document_type follows uppercase identifier rules, displayName and description lengths are respected, detection keywords meet count and length limits, and fields adhere to key, label, type, required, helpText, and options constraints.
- Missing schema version: When saving binder metadata, ensure document_type and schema_version correspond to an existing schema; otherwise validation throws an error.
- Engine timeouts: If the engine does not respond within the configured timeout, the server returns a timeout error and leaves the cover staged for retry.
- Classification mismatches: Use detection keywords for custom document types and verify that the engine receives the correct schemas_json during processing.

**Section sources**
- [server.ts:333-435](file://server.ts#L333-L435)
- [server.ts:453-508](file://server.ts#L453-L508)
- [server.ts:945-956](file://server.ts#L945-L956)
- [api.py:59-90](file://engine/api.py#L59-L90)

## Conclusion
The OCR document schema system provides a robust, versioned mechanism for defining flexible metadata fields per document type. It integrates tightly with the extraction pipeline, enforces strict validation, and supports extensibility through controlled schema updates. By linking binders to specific schema versions and validating metadata against those schemas, the system ensures consistent data quality while allowing future document types to be added without breaking existing workflows.

[No sources needed since this section summarizes without analyzing specific files]