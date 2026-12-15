# Training Operations API

<cite>
**Referenced Files in This Document**
- [server.ts](file://server.ts)
- [engine/api.py](file://engine/api.py)
- [engine/train.py](file://engine/train.py)
- [engine/dataset.py](file://engine/dataset.py)
- [migrations/002-ocr-document-schemas.ts](file://migrations/002-ocr-document-schemas.ts)
- [src/types.ts](file://src/types.ts)
- [src/lib/api.ts](file://src/lib/api.ts)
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
This document provides comprehensive API documentation for training and learning loop operations, including classifier retraining, lexicon rebuilding, and OCR schema management. It covers authentication using the x-training-token header, request/response schemas for training jobs, status monitoring, OCR schema CRUD operations, validation rules, error handling, and security considerations.

## Project Structure
The training and OCR schema features span two services:
- Express server (TypeScript): exposes REST endpoints, enforces access control, validates inputs, persists OCR schemas, and proxies training/lexicon requests to the engine.
- Engine (Python FastAPI): performs model training, corpus assembly, and lexicon rebuilds.

```mermaid
graph TB
Client["Client"] --> Server["Express Server<br/>server.ts"]
Server --> Engine["Engine API<br/>engine/api.py"]
Engine --> Train["Classifier Trainer<br/>engine/train.py"]
Engine --> Dataset["Corpus & Lexicon<br/>engine/dataset.py"]
Server --> DB["SQLite Database<br/>OCR Schemas + Binders"]
```

**Diagram sources**
- [server.ts:595-747](file://server.ts#L595-L747)
- [engine/api.py:93-113](file://engine/api.py#L93-L113)
- [engine/train.py:22-76](file://engine/train.py#L22-L76)
- [engine/dataset.py:73-137](file://engine/dataset.py#L73-L137)

**Section sources**
- [server.ts:595-747](file://server.ts#L595-L747)
- [engine/api.py:93-113](file://engine/api.py#L93-L113)

## Core Components
- Authentication: All training-related endpoints require a valid token via the x-training-token header. If OCR_TRAINING_TOKEN is not configured, endpoints return 503.
- OCR Schema Management: Create, list, and update custom document types with field definitions and detection keywords.
- Training Endpoints: Retrain classifier and rebuild lexicon from corrections and corpus.
- Status Monitoring: Query corpus size, pending corrections, and engine configuration.

**Section sources**
- [server.ts:437-451](file://server.ts#L437-L451)
- [server.ts:595-747](file://server.ts#L595-L747)
- [engine/api.py:93-113](file://engine/api.py#L93-L113)

## Architecture Overview
The server acts as an orchestrator: it validates and authorizes requests, persists OCR schemas, and forwards training/lexicon tasks to the engine. The engine builds a corpus from folder transcripts and corrections, trains a classifier, and updates the lexicon.

```mermaid
sequenceDiagram
participant C as "Client"
participant S as "Server (server.ts)"
participant E as "Engine (engine/api.py)"
participant T as "Trainer (engine/train.py)"
participant D as "Dataset (engine/dataset.py)"
C->>S : POST /api/engine/train (x-training-token)
S->>E : POST /train { datasetPath }
E->>T : train_classifier(datasetPath)
T->>D : build_corpus(datasetPath)
D-->>T : Corpus(texts, labels, per_class, corrections)
T-->>E : Validation metrics + artifacts
E-->>S : JSON result
S-->>C : Training result
```

**Diagram sources**
- [server.ts:681-722](file://server.ts#L681-L722)
- [engine/api.py:93-101](file://engine/api.py#L93-L101)
- [engine/train.py:22-76](file://engine/train.py#L22-L76)
- [engine/dataset.py:73-94](file://engine/dataset.py#L73-L94)

## Detailed Component Analysis

### Authentication and Access Control
- Header: x-training-token must match the server’s OCR_TRAINING_TOKEN environment variable.
- Behavior:
  - If OCR_TRAINING_TOKEN is not set, endpoints respond with 503 and a message instructing configuration.
  - If token mismatch or missing, endpoints respond with 403.
- Scope: Applies to all training and OCR schema mutation endpoints.

```mermaid
flowchart TD
Start(["Request"]) --> CheckEnv{"OCR_TRAINING_TOKEN set?"}
CheckEnv --> |No| Return503["Return 503<br/>Configure OCR_TRAINING_TOKEN"]
CheckEnv --> |Yes| CompareToken{"x-training-token matches?"}
CompareToken --> |No| Return403["Return 403<br/>Valid token required"]
CompareToken --> |Yes| Proceed["Proceed to endpoint logic"]
```

**Diagram sources**
- [server.ts:437-451](file://server.ts#L437-L451)

**Section sources**
- [server.ts:437-451](file://server.ts#L437-L451)

### OCR Schema Management

#### List Active Schemas
- Endpoint: GET /api/ocr/schemas
- Authentication: Not required
- Response: Array of active schemas with fields, display name, description, detection keywords, and built-in flag.

**Section sources**
- [server.ts:595-597](file://server.ts#L595-L597)
- [server.ts:318-327](file://server.ts#L318-L327)

#### Create Schema
- Endpoint: POST /api/ocr/schemas
- Authentication: Required (x-training-token)
- Request Body:
  - documentType: uppercase identifier (A-Z0-9_). Must not be UNKNOWN.
  - displayName: string, max 100 chars.
  - description: string, max 500 chars.
  - detectionKeywords: array of strings, max 30, each ≤100 chars. Custom types require at least one keyword; built-ins cannot override keywords.
  - fields: array of metadata field objects (max 50), each with key, label, type, required, helpText, options.
- Field Rules:
  - key: lowercase letters, digits, underscores; starts with letter; max 40 chars; unique within schema; reserved keys blocked.
  - label: string, trimmed, max 80 chars.
  - type: text | date | number | boolean | select.
  - required: boolean.
  - helpText: string, max 300 chars.
  - options: array of strings, max 40; only allowed for select type; each option trimmed, non-empty, ≤80 chars.
- Response: Created schema object (201) or error (400/409).

**Section sources**
- [server.ts:599-634](file://server.ts#L599-L634)
- [server.ts:333-435](file://server.ts#L333-L435)

#### Update Schema
- Endpoint: PUT /api/ocr/schemas/:documentType
- Authentication: Required (x-training-token)
- Behavior: Deactivates current active version and inserts a new version with incremented schema_version.
- Response: Updated active schema (200) or error (400/404).

**Section sources**
- [server.ts:636-679](file://server.ts#L636-L679)

#### Schema Storage Model
- Table: ocr_document_schemas
- Columns: document_type, schema_version, display_name, description, detection_keywords_json, fields_json, is_active, created_at
- Indexes: Unique index on (document_type) where is_active = 1; index on (document_type, schema_version)

**Section sources**
- [migrations/002-ocr-document-schemas.ts:12-45](file://migrations/002-ocr-document-schemas.ts#L12-L45)

### Training Endpoints

#### Retrain Classifier
- Endpoint: POST /api/engine/train
- Authentication: Required (x-training-token)
- Request: No body required; server sends dataset path to engine.
- Engine Flow:
  - Build corpus from folder transcripts and corrections.jsonl.
  - Validate minimum classes (≥2).
  - Train LinearSVC with TF-IDF vectorizer.
  - Persist model and vectorizer artifacts.
- Response:
  - documents: count of texts
  - classes: number of unique labels
  - perClass: counts per class
  - corrections: number of corrections used
  - validation.accuracy and validation.macroF1
  - datasetPath and artifacts paths

```mermaid
sequenceDiagram
participant S as "Server"
participant E as "Engine"
participant T as "Trainer"
participant D as "Dataset"
S->>E : POST /train { datasetPath }
E->>T : train_classifier(datasetPath)
T->>D : build_corpus(datasetPath)
D-->>T : Corpus
T-->>E : Metrics + artifacts
E-->>S : Result
S-->>Client : JSON
```

**Diagram sources**
- [server.ts:681-722](file://server.ts#L681-L722)
- [engine/api.py:93-101](file://engine/api.py#L93-L101)
- [engine/train.py:22-76](file://engine/train.py#L22-L76)
- [engine/dataset.py:73-94](file://engine/dataset.py#L73-L94)

**Section sources**
- [server.ts:681-722](file://server.ts#L681-L722)
- [engine/api.py:93-101](file://engine/api.py#L93-L101)
- [engine/train.py:22-76](file://engine/train.py#L22-L76)

#### Rebuild Lexicon
- Endpoint: POST /api/engine/lexicon
- Authentication: Required (x-training-token)
- Behavior: Merges corrected values into the re-spacing vocabulary and writes lexicon.json.
- Response:
  - words: total word count
  - added: sorted list of newly added words
  - previousWords: count before merge
  - lexiconPath: file path written

```mermaid
flowchart TD
Start(["POST /lexicon"]) --> LoadCorrections["Load corrections.jsonl"]
LoadCorrections --> ExtractWords["Extract candidate words from correctedValue"]
ExtractWords --> MergeLexicon["Merge with existing lexicon"]
MergeLexicon --> WriteFile["Write lexicon.json"]
WriteFile --> ReturnResult["Return stats"]
```

**Diagram sources**
- [server.ts:724-747](file://server.ts#L724-L747)
- [engine/api.py:104-113](file://engine/api.py#L104-L113)
- [engine/dataset.py:97-137](file://engine/dataset.py#L97-L137)

**Section sources**
- [server.ts:724-747](file://server.ts#L724-L747)
- [engine/api.py:104-113](file://engine/api.py#L104-L113)
- [engine/dataset.py:97-137](file://engine/dataset.py#L97-L137)

### Status Monitoring

#### Engine Configuration
- Endpoint: GET /api/engine/config
- Response: engine name, device, maxDimension, models, concurrency, timeoutMs.

**Section sources**
- [server.ts:515-524](file://server.ts#L515-L524)

#### Warmup Engine
- Endpoint: POST /api/engine/warmup
- Behavior: Proxies warmup to engine to load models once.

**Section sources**
- [server.ts:527-550](file://server.ts#L527-L550)

#### Corpus Summary
- Endpoint: GET /api/engine/corpus
- Response: datasetPath, documents, classes, perClass, corrections, correctionsPending.

**Section sources**
- [server.ts:554-593](file://server.ts#L554-L593)

## Dependency Analysis

```mermaid
graph LR
A["server.ts"] --> B["engine/api.py"]
B --> C["engine/train.py"]
B --> D["engine/dataset.py"]
A --> E["migrations/002-ocr-document-schemas.ts"]
A --> F["src/types.ts"]
A --> G["src/lib/api.ts"]
```

**Diagram sources**
- [server.ts:595-747](file://server.ts#L595-L747)
- [engine/api.py:93-113](file://engine/api.py#L93-L113)
- [engine/train.py:22-76](file://engine/train.py#L22-L76)
- [engine/dataset.py:73-137](file://engine/dataset.py#L73-L137)
- [migrations/002-ocr-document-schemas.ts:12-45](file://migrations/002-ocr-document-schemas.ts#L12-L45)
- [src/types.ts:68-87](file://src/types.ts#L68-L87)
- [src/lib/api.ts:69-114](file://src/lib/api.ts#L69-L114)

**Section sources**
- [server.ts:595-747](file://server.ts#L595-L747)
- [engine/api.py:93-113](file://engine/api.py#L93-L113)

## Performance Considerations
- Timeout Handling: Both training and lexicon endpoints use configurable timeouts (ENGINE_REQUEST_TIMEOUT_MS). Timeouts return 504; other failures return 502.
- Concurrency: ENGINE_CONCURRENCY controls engine processing threads; default is conservative for single-CPU environments.
- Payload Limits: Image uploads and schema payloads have explicit limits to prevent abuse.
- Artifact Persistence: Model and vectorizer artifacts are written to disk; ensure sufficient storage and read permissions.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common errors and resolutions:
- 503: OCR training changes disabled. Configure OCR_TRAINING_TOKEN on the server.
- 403: Valid token required. Ensure x-training-token matches OCR_TRAINING_TOKEN.
- 400: Invalid OCR schema. Check documentType format, field rules, and constraints.
- 409: Schema already exists for documentType. Use PUT to update.
- 422: Engine returned invalid payload or value errors during training.
- 502/504: Engine unreachable or timed out. Verify ENGINE_URL and timeout settings.

**Section sources**
- [server.ts:437-451](file://server.ts#L437-L451)
- [server.ts:599-634](file://server.ts#L599-L634)
- [server.ts:636-679](file://server.ts#L636-L679)
- [server.ts:681-722](file://server.ts#L681-L722)
- [server.ts:724-747](file://server.ts#L724-L747)

## Conclusion
The Training Operations API provides secure, validated endpoints for managing OCR schemas and executing training workflows. Authentication via x-training-token ensures only authorized clients can modify training state. The system integrates corpus assembly, model training, and lexicon rebuilding with robust validation and error handling.

[No sources needed since this section summarizes without analyzing specific files]

## Appendices

### Request/Response Schemas

#### OCR Schema Object
- documentType: string (uppercase identifier)
- schemaVersion: number
- displayName: string
- description: string
- detectionKeywords: string[]
- fields: OcrMetadataField[]
- builtIn: boolean

**Section sources**
- [src/types.ts:68-87](file://src/types.ts#L68-L87)

#### Training Result
- documents: number
- classes: number
- perClass: Record<string, number>
- corrections: number
- validation: { accuracy: number; macroF1: number }
- datasetPath: string
- artifacts: string[]

**Section sources**
- [src/lib/api.ts:69-80](file://src/lib/api.ts#L69-L80)

#### Lexicon Rebuild Result
- words: number
- added: string[]
- previousWords: number
- lexiconPath: string

**Section sources**
- [src/lib/api.ts:82-87](file://src/lib/api.ts#L82-L87)