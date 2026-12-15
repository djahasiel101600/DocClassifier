# Backend API Server

<cite>
**Referenced Files in This Document**
- [server.ts](file://server.ts)
- [package.json](file://package.json)
- [migrate.ts](file://migrate.ts)
- [001-initial-schema.ts](file://migrations/001-initial-schema.ts)
- [002-ocr-document-schemas.ts](file://migrations/002-ocr-document-schemas.ts)
- [003-engine-runs.ts](file://migrations/003-engine-runs.ts)
- [004-field-corrections.ts](file://migrations/004-field-corrections.ts)
- [types.ts](file://src/types.ts)
- [api.ts](file://src/lib/api.ts)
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

The Express.js backend API server manages physical binder records, OCR document schemas, classification training operations, circulation and audit workflows, and integration with an external OCR engine. It persists data in a `better-sqlite3` database, applies migrations at startup, validates input, enforces authentication for training-related endpoints, and exposes RESTful endpoints consumed by the React frontend client.

Key responsibilities include:

- Binder registry, search, batch creation, metadata updates, field corrections, deletion, and circulation state transitions.
- OCR schema management with versioning and built-in document types.
- Training orchestration, lexicon rebuilds, warmup, corpus inspection, and correction export tracking.
- Cover image storage, safe static serving, and OCR processing through the configured engine.
- Location, category, circulation log, audit, and reporting endpoints.
- Migration-driven schema evolution with idempotent application.

## Project Structure

The backend is centered on a single Express application file that initializes configuration, database connections, migrations, utility functions, and route handlers. Supporting files define TypeScript types, the frontend API client, migration scripts, and package metadata.

```mermaid
graph TB
Client["Frontend Client"] --> Express["Express Application<br/>server.ts"]
Express --> Database["better-sqlite3 Database"]
Express --> Engine["OCR Engine<br/>ENGINE_URL"]
Express --> Filesystem["Dataset and Cover Storage"]
Migrations["Migration Scripts<br/>001 to 004"] --> Database
Types["TypeScript Models<br/>src/types.ts"] --> Client
ApiClient["Frontend API Client<br/>src/lib/api.ts"] --> Client
```

**Diagram sources**
- [server.ts:1-113](file://server.ts#L1-L113)
- [001-initial-schema.ts:1-101](file://migrations/001-initial-schema.ts#L1-L101)
- [002-ocr-document-schemas.ts:1-46](file://migrations/002-ocr-document-schemas.ts#L1-L46)
- [003-engine-runs.ts:1-39](file://migrations/003-engine-runs.ts#L1-L39)
- [004-field-corrections.ts:1-32](file://migrations/004-field-corrections.ts#L1-L32)
- [types.ts:1-281](file://src/types.ts#L1-L281)
- [api.ts:1-394](file://src/lib/api.ts#L1-L394)

**Section sources**
- [server.ts:1-113](file://server.ts#L1-L113)
- [package.json:1-44](file://package.json#L1-L44)

## Core Components

### Configuration and Runtime Settings

The server reads environment variables for port, engine URL, timeout, concurrency, device, model names, dataset directory, and database path. It validates the engine request timeout, creates required directories, and configures SQLite with WAL journal mode and foreign keys enabled.

Important runtime settings include:

| Setting | Purpose | Default or Behavior |
|---|---|---|
| `PORT` | HTTP server port | `3000` if unset |
| `ENGINE_URL` | External OCR engine base URL | `http://127.0.0.1:8100` |
| `ENGINE_REQUEST_TIMEOUT_MS` | Timeout for engine calls | Between `1000` and `600000`; defaults to `120000` |
| `ENGINE_MAX_DIMENSION` | Maximum image dimension sent to the engine | Bounded integer |
| `ENGINE_CONCURRENCY` | Engine task concurrency | Bounded integer |
| `ENGINE_DEVICE` | Engine execution device | Lowercased value from environment |
| `ENGINE_DET_MODEL` | Detection model name | `PP-OCRv5_mobile_det` |
| `ENGINE_REC_MODEL` | Recognition model name | `PP-OCRv5_mobile_rec` |
| `DATASET_DIR` | Shared dataset directory used by the engine | Resolved from environment or project root |
| `DB_PATH` | SQLite database file path | Resolved from environment or `data/docclassifier.db` |

**Section sources**
- [server.ts:17-76](file://server.ts#L17-L76)

### Database Initialization and Migration System

On startup, the server creates the `schema_migrations` table and applies migrations in order. Each migration is applied once per identifier, wrapped in a transaction, and recorded after successful execution. The standalone migration script supports manual migration runs.

Migration lifecycle:

1. Create `schema_migrations`.
2. Check whether each migration has already been applied.
3. Run the migration function inside a transaction.
4. Insert the migration identifier.
5. Continue to the next migration.

| Migration | Responsibility |
|---|---|
| `001-initial-schema` | Creates locations, categories, binders, circulation logs, audits, audit items, reserved stickers, and indexes |
| `002-ocr-document-schemas` | Adds binder OCR columns, creates `ocr_document_schemas`, seeds built-in document types |
| `003-engine-runs` | Records full engine read results, confidence, line data, and engine metadata |
| `004-field-corrections` | Stores human corrections as training signals with export tracking |

**Section sources**
- [server.ts:74-113](file://server.ts#L74-L113)
- [migrate.ts:1-45](file://migrate.ts#L1-L45)
- [001-initial-schema.ts:1-101](file://migrations/001-initial-schema.ts#L1-L101)
- [002-ocr-document-schemas.ts:1-46](file://migrations/002-ocr-document-schemas.ts#L1-L46)
- [003-engine-runs.ts:1-39](file://migrations/003-engine-runs.ts#L1-L39)
- [004-field-corrections.ts:1-32](file://migrations/004-field-corrections.ts#L1-L32)

### Authentication for Training Operations

Training-related endpoints require the `x-training-token` header. If `OCR_TRAINING_TOKEN` is not configured, the server returns a `503` response indicating that OCR training changes are disabled. Otherwise, the token is compared using constant-time comparison to prevent timing attacks.

Authentication behavior:

- Missing token configuration disables training endpoints with `503`.
- Invalid or missing token returns `403`.
- Valid token allows schema creation/update, training, and lexicon rebuild.

**Section sources**
- [server.ts:437-451](file://server.ts#L437-L451)

### Input Validation and Error Handling Strategy

Input validation occurs close to each endpoint. Common patterns include:

- Numeric ID validation with positive integer checks.
- String trimming and length limits.
- Enumerated status, action, and confidence values.
- JSON parsing with fallbacks for malformed payloads.
- Metadata schema enforcement against stored OCR field definitions.
- Base64 image decoding, MIME validation, and size limits.

Error responses generally follow this structure:

| Status | Meaning |
|---|---|
| `400` | Invalid input, missing required fields, or constraint violation |
| `403` | Missing or invalid training token |
| `404` | Resource not found |
| `409` | Conflict, such as duplicate schema or sticker assignment |
| `500` | Internal server error |
| `502` | Bad gateway or invalid engine response |
| `504` | Engine request timeout |

**Section sources**
- [server.ts:333-435](file://server.ts#L333-L435)
- [server.ts:453-508](file://server.ts#L453-L508)
- [server.ts:765-956](file://server.ts#L765-L956)
- [server.ts:1584-1691](file://server.ts#L1584-L1691)

## Architecture Overview

The API acts as an orchestrator between the frontend, SQLite database, filesystem, and external OCR engine. It does not embed OCR inference logic; instead, it forwards images and schema information to the engine and stores recognition results, corrections, and audit history locally.

```mermaid
sequenceDiagram
participant Frontend as "Frontend"
participant API as "Express API"
participant DB as "SQLite Database"
participant Engine as "OCR Engine"
participant FS as "Filesystem"
Frontend->>API : "POST /api/engine/process"
API->>FS : "Validate and prepare cover image"
API->>Engine : "POST /process with image and active schemas"
Engine-->>API : "OCR result, confidence, lines, metadata"
API->>DB : "Insert engine run record"
API-->>Frontend : "Normalized extraction result"
Frontend->>API : "PATCH /api/binders/ : id/correction"
API->>DB : "Update binder fields"
API->>FS : "Append correction record"
API-->>Frontend : "Correction count and updated binder"
```

**Diagram sources**
- [server.ts:765-956](file://server.ts#L765-L956)
- [server.ts:1584-1691](file://server.ts#L1584-L1691)

## Detailed Component Analysis

### Binder Management Endpoints

Binder endpoints support listing, lookup by QR token or code, retrieval by ID, batch creation, duplicate checking, metadata updates, field corrections, deletion, circulation actions, and bulk relocation.

| Endpoint | Method | Purpose | Key Request Fields | Key Response Fields |
|---|---|---|---|---|
| `/api/binders` | GET | List binders with filtering and sorting | `search`, `status`, `categoryId`, `locationId`, `cabinet`, `overdueOnly`, `sortBy`, `sortDir` | Array of normalized binder objects |
| `/api/binders/by-qr/:token` | GET | Lookup binder by QR token, FV:BND payload, or binder code | Path parameter `token` | `{ binder, logs }` |
| `/api/binders/:id` | GET | Retrieve binder and circulation timeline | Path parameter `id` | `{ binder, logs }` |
| `/api/binders/check-duplicates` | POST | Pre-commit duplicate detection | `items[]` with title, date coverage, series, volume | `{ matches }` |
| `/api/binders/batch` | POST | Commit staged binders | `items[]`, `operatorName` | `{ count, binders }` |
| `/api/binders/:id` | PATCH | Update binder metadata and optional OCR metadata | Partial binder fields, optional `metadata` | Updated binder object |
| `/api/binders/:id/correction` | PATCH | Submit clerk corrections | `corrections[]`, `operatorName` | `{ corrections, binder }` |
| `/api/binders/:id` | DELETE | Delete binder | Path parameter `id` | `{ deleted: true }` |
| `/api/binders/:id/circulate` | POST | Change circulation state | `action`, `actorName`, `department`, `dueDate`, `targetLocationId`, `notes` | Updated binder object |
| `/api/binders/bulk-relocate` | POST | Move multiple binders | `binderIds[]`, `targetLocationId`, `actorName`, `notes` | `{ updatedCount }` |

Binder normalization maps database rows into typed frontend structures, including computed location labels, category joins, OCR schema joins, and metadata parsing.

**Section sources**
- [server.ts:958-1034](file://server.ts#L958-L1034)
- [server.ts:1036-1083](file://server.ts#L1036-L1083)
- [server.ts:1085-1125](file://server.ts#L1085-L1125)
- [server.ts:1234-1403](file://server.ts#L1234-L1403)
- [server.ts:1405-1522](file://server.ts#L1405-L1522)
- [server.ts:1524-1571](file://server.ts#L1524-L1571)
- [server.ts:1584-1691](file://server.ts#L1584-L1691)
- [server.ts:1693-1706](file://server.ts#L1693-L1706)
- [server.ts:1708-1807](file://server.ts#L1708-L1807)
- [server.ts:1809-1851](file://server.ts#L1809-L1851)

### OCR Schema Management

OCR schemas define document types, versions, display names, descriptions, detection keywords, and metadata fields. Built-in document types cannot accept custom detection keywords, while custom types require at least one keyword.

| Endpoint | Method | Authentication | Purpose |
|---|---|---|---|
| `/api/ocr/schemas` | GET | None | Return active OCR schemas |
| `/api/ocr/schemas` | POST | `x-training-token` | Create new schema version 1 |
| `/api/ocr/schemas/:documentType` | PUT | `x-training-token` | Increment schema version and activate new definition |

Schema validation enforces:

- Uppercal identifier rules for document type.
- Display name length limits.
- Description length limits.
- Up to 30 non-empty detection keywords.
- Reserved key protection.
- Field key format and uniqueness.
- Label length limits.
- Supported field types: `text`, `date`, `number`, `boolean`, `select`.
- Select options validation.
- Boolean and number constraints during binder metadata validation.

**Section sources**
- [server.ts:318-327](file://server.ts#L318-L327)
- [server.ts:333-435](file://server.ts#L333-L435)
- [server.ts:595-679](file://server.ts#L595-L679)

### OCR Engine Communication

The API proxies OCR operations to the configured engine. It reports engine configuration, warms up models, inspects the corpus, processes cover images, triggers training, and rebuilds the lexicon.

| Endpoint | Method | Purpose | Notes |
|---|---|---|---|
| `/api/engine/config` | GET | Report engine configuration | Uses environment-derived settings |
| `/api/engine/warmup` | POST | Warm up OCR models | Returns engine response or `502` |
| `/api/engine/corpus` | GET | Count dataset documents and pending corrections | Scans filesystem on demand |
| `/api/engine/process` | POST | Process cover image through OCR | Validates image, sends active schemas, records engine run |
| `/api/engine/train` | POST | Train classifier | Requires `x-training-token`; marks exported corrections |
| `/api/engine/lexicon` | POST | Rebuild lexicon | Requires `x-training-token` |

Cover processing validates MIME type, decodes base64, rejects oversized images, builds a multipart form, forwards active schemas, parses engine output, matches suggested category prefix, records engine run details, and returns normalized extraction results.

```mermaid
flowchart TD
Start["Receive cover image"] --> ValidateMime["Validate MIME type"]
ValidateMime --> DecodeBase64["Decode and validate base64"]
DecodeBase64 --> SizeCheck{"Size within limit?"}
SizeCheck --> |No| Reject["Return 400 error"]
SizeCheck --> |Yes| BuildForm["Build multipart form"]
BuildForm --> SendToEngine["POST to ENGINE_URL/process"]
SendToEngine --> ParseResponse{"Valid JSON?"}
ParseResponse --> |No| BadGateway["Return 502"]
ParseResponse --> |Yes| Normalize["Normalize fields and confidence"]
Normalize --> MatchCategory["Match category by prefix and text"]
MatchCategory --> RecordRun["Insert engine run row"]
RecordRun --> Respond["Return extraction result"]
```

**Diagram sources**
- [server.ts:765-956](file://server.ts#L765-L956)

**Section sources**
- [server.ts:510-593](file://server.ts#L510-L593)
- [server.ts:681-747](file://server.ts#L681-L747)
- [server.ts:749-762](file://server.ts#L749-L762)
- [server.ts:765-956](file://server.ts#L765-L956)

### Sticker Reservation

Pre-printed sequential QR stickers can be reserved in batches. The reservation endpoint validates batch size, generates sequential binder codes and random QR tokens, inserts them atomically, and returns created sticker records.

| Endpoint | Method | Purpose |
|---|---|---|
| `/api/stickers/reserved` | GET | List recent reserved stickers and counts |
| `/api/stickers/reserve` | POST | Reserve a batch of stickers |

**Section sources**
- [server.ts:1127-1195](file://server.ts#L1127-L1195)

### Locations, Categories, Circulation Logs, Audits, and Reports

Administrative endpoints manage physical locations, document categories, circulation logs, shelf audits, and inventory reports.

| Area | Endpoints | Notes |
|---|---|---|
| Locations | `GET /api/locations`, `POST /api/locations`, `DELETE /api/locations/:id` | Enforces unique zone/cabinet/shelf and prevents deletion when binders remain |
| Categories | `GET /api/categories`, `POST /api/categories`, `PATCH /api/categories/:id`, `DELETE /api/categories/:id` | Supports name, code prefix, keywords, and description |
| Circulation Logs | `GET /api/circulation` | Optional action filter, limited to recent entries |
| Audits | `GET /api/audits`, `POST /api/audits`, `GET /api/audits/:id`, `POST /api/audits/:id/scan`, `POST /api/audits/:id/complete` | Tracks expected, verified, and missing items |
| Reports | `GET /api/reports` | Aggregates totals, category distribution, cabinet capacity, and recent movements |

**Section sources**
- [server.ts:1853-1928](file://server.ts#L1853-L1928)
- [server.ts:1930-2025](file://server.ts#L1930-L2025)
- [server.ts:2027-2067](file://server.ts#L2027-L2067)
- [server.ts:2069-2307](file://server.ts#L2069-L2307)
- [server.ts:2309-2393](file://server.ts#L2309-L2393)

### Data Models and Frontend Contract

The TypeScript types define the contract between the backend and frontend. They include binder states, circulation actions, OCR metadata fields, engine info, extraction results, audit summaries, and report shapes. The frontend API client wraps these contracts and handles error propagation.

Key model groups:

- Binder and related identifiers.
- OCR metadata field definitions.
- OCR extraction result with confidence, review reasons, evidence, and engine metadata.
- Reserved sticker records.
- Duplicate match records.
- Audit summary and item rows.
- Reports summary with totals, category distribution, cabinet statistics, and recent movements.

**Section sources**
- [types.ts:1-281](file://src/types.ts#L1-L281)
- [api.ts:1-394](file://src/lib/api.ts#L1-L394)

## Dependency Analysis

The backend depends on:

- `express` for HTTP routing and middleware.
- `better-sqlite3` for synchronous database access.
- `dotenv` for environment loading.
- Node built-ins for crypto, filesystem, path, and URL utilities.
- Migration modules for schema evolution.
- The external OCR engine via HTTP.

```mermaid
graph LR
Server["server.ts"] --> Express["express"]
Server --> Sqlite["better-sqlite3"]
Server --> Dotenv["dotenv"]
Server --> Crypto["node:crypto"]
Server --> Fs["node:fs"]
Server --> Path["node:path"]
Server --> Url["node:url"]
Server --> Mig001["migration 001"]
Server --> Mig002["migration 002"]
Server --> Mig003["migration 003"]
Server --> Mig004["migration 004"]
Server --> Engine["External OCR Engine"]
```

**Diagram sources**
- [server.ts:1-113](file://server.ts#L1-L113)
- [package.json:16-31](file://package.json#L16-L31)

**Section sources**
- [package.json:1-44](file://package.json#L1-L44)
- [server.ts:1-113](file://server.ts#L1-L113)

## Performance Considerations

The server uses synchronous SQLite operations, which are efficient for small-to-medium workloads but should be monitored under high concurrency. Recommendations for production include:

- Keep `ENGINE_REQUEST_TIMEOUT_MS` bounded and tuned to expected model load times.
- Use `ENGINE_CONCURRENCY` conservatively because the PP-OCR session is not thread-safe.
- Limit large JSON payloads with the existing `15mb` body parser limit.
- Avoid unbounded queries; use filters like `status`, `categoryId`, `locationId`, and `cabinet`.
- Monitor filesystem access for corpus scanning and correction export.
- Add rate limiting behind a reverse proxy or dedicated middleware before exposing to untrusted clients.
- Enable HTTPS termination at the edge.
- Back up the SQLite database and dataset directory regularly.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide

Common issues and their likely causes:

| Symptom | Likely Cause | Resolution |
|---|---|---|
| Training endpoints return `503` | `OCR_TRAINING_TOKEN` is not configured | Set the environment variable and restart the server |
| Training endpoints return `403` | Missing or invalid `x-training-token` header | Include the configured token in requests |
| OCR processing returns `502` | Engine returned non-JSON or failed | Check `ENGINE_URL`, network reachability, and engine logs |
| OCR processing returns `504` | Engine call timed out | Increase `ENGINE_REQUEST_TIMEOUT_MS` or investigate engine performance |
| Cover upload rejected | Unsupported MIME or oversized base64 | Use JPEG, PNG, or WebP under the enforced size limit |
| Batch commit fails | Missing title or duplicate sticker assignment | Provide titles and ensure pre-assigned codes are unused |
| Location deletion fails | Binders still reference the location | Relocate binders first |
| Metadata update fails | Schema mismatch or invalid field value | Ensure `documentType`, `schemaVersion`, and `metadata` match the active schema |

**Section sources**
- [server.ts:437-451](file://server.ts#L437-L451)
- [server.ts:765-956](file://server.ts#L765-L956)
- [server.ts:1405-1522](file://server.ts#L1405-L1522)
- [server.ts:1853-1928](file://server.ts#L1853-L1928)
- [server.ts:1524-1571](file://server.ts#L1524-L1571)

## Conclusion

The backend API provides a complete operational surface for binder management, OCR schema evolution, training orchestration, circulation workflows, audits, and reporting. It integrates securely with an external OCR engine, validates inputs rigorously, protects training operations with token-based authentication, and evolves its schema through idempotent migrations. For production deployment, add explicit rate limiting, HTTPS termination, structured logging, and monitoring around engine calls and database operations.

[No sources needed since this section summarizes without analyzing specific files]

## Appendices

### REST Endpoint Reference

| Category | Endpoint | Method | Authentication | Summary |
|---|---|---|---|---|
| Engine | `/api/engine/config` | GET | None | Returns engine configuration |
| Engine | `/api/engine/warmup` | POST | None | Warms up OCR models |
| Engine | `/api/engine/corpus` | GET | None | Returns dataset and correction counts |
| Engine | `/api/engine/process` | POST | None | Processes cover image through OCR |
| Engine | `/api/engine/train` | POST | `x-training-token` | Trains classifier |
| Engine | `/api/engine/lexicon` | POST | `x-training-token` | Rebuilds lexicon |
| OCR Schemas | `/api/ocr/schemas` | GET | None | Lists active schemas |
| OCR Schemas | `/api/ocr/schemas` | POST | `x-training-token` | Creates schema |
| OCR Schemas | `/api/ocr/schemas/:documentType` | PUT | `x-training-token` | Updates schema |
| Covers | `/api/covers/:filename` | GET | None | Serves stored cover image |
| Binders | `/api/binders` | GET | None | Lists binders |
| Binders | `/api/binders/by-qr/:token` | GET | None | Looks up binder by QR or code |
| Binders | `/api/binders/:id` | GET | None | Gets binder and logs |
| Binders | `/api/binders/check-duplicates` | POST | None | Checks staged duplicates |
| Binders | `/api/binders/batch` | POST | None | Commits batch |
| Binders | `/api/binders/:id` | PATCH | None | Updates binder |
| Binders | `/api/binders/:id/correction` | PATCH | None | Submits field corrections |
| Binders | `/api/binders/:id` | DELETE | None | Deletes binder |
| Binders | `/api/binders/:id/circulate` | POST | None | Changes circulation state |
| Binders | `/api/binders/bulk-relocate` | POST | None | Bulk relocation |
| Stickers | `/api/stickers/reserved` | GET | None | Lists reserved stickers |
| Stickers | `/api/stickers/reserve` | POST | None | Reserves stickers |
| Locations | `/api/locations` | GET | None | Lists locations |
| Locations | `/api/locations` | POST | None | Creates location |
| Locations | `/api/locations/:id` | DELETE | None | Deletes location |
| Categories | `/api/categories` | GET | None | Lists categories |
| Categories | `/api/categories` | POST | None | Creates category |
| Categories | `/api/categories/:id` | PATCH | None | Updates category |
| Categories | `/api/categories/:id` | DELETE | None | Deletes category |
| Circulation | `/api/circulation` | GET | None | Lists circulation logs |
| Audits | `/api/audits` | GET | None | Lists audits |
| Audits | `/api/audits` | POST | None | Creates audit |
| Audits | `/api/audits/:id` | GET | None | Gets audit detail |
| Audits | `/api/audits/:id/scan` | POST | None | Scans audit item |
| Audits | `/api/audits/:id/complete` | POST | None | Completes audit |
| Reports | `/api/reports` | GET | None | Returns inventory summary |

[No sources needed since this appendix summarizes endpoints already analyzed above]