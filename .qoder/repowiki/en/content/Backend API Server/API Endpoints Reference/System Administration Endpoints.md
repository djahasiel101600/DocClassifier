# System Administration Endpoints

<cite>
**Referenced Files in This Document**
- [server.ts](file://server.ts)
- [engine/api.py](file://engine/api.py)
- [src/lib/api.ts](file://src/lib/api.ts)
- [package.json](file://package.json)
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
This document provides detailed API documentation for system administration endpoints related to cover image management, OCR engine integration, configuration exposure, and administrative utilities. It focuses on secure file handling, authentication mechanisms, input validation, path traversal protection, MIME type validation, and monitoring endpoints suitable for production deployment.

## Project Structure
The server is an Express application that:
- Serves static cover images through a protected endpoint.
- Accepts base64-encoded cover images, validates them, and stores them securely.
- Proxies OCR processing to a separate FastAPI-based extraction engine.
- Exposes configuration, corpus statistics, and training-related administrative endpoints.
- Uses environment variables for configuration and token-based authorization for sensitive operations.

```mermaid
graph TB
Client["Client or Scanner"] --> Server["Express Server<br/>server.ts"]
Server --> Covers["Cover Image Store<br/>data/covers"]
Server --> DB["SQLite Database<br/>better-sqlite3"]
Server --> Engine["Extraction Engine<br/>FastAPI /api/*"]
Client --> Engine
```

**Diagram sources**
- [server.ts:1-80](file://server.ts#L1-L80)
- [engine/api.py:1-40](file://engine/api.py#L1-L40)

**Section sources**
- [server.ts:1-80](file://server.ts#L1-L80)
- [engine/api.py:1-40](file://engine/api.py#L1-L40)

## Core Components
- Cover image storage and serving:
  - Securely saves base64-encoded images with MIME validation and size limits.
  - Serves stored images via a parameterized route with strict filename validation and path traversal protection.
- OCR engine integration:
  - Configuration endpoint exposes engine settings.
  - Warmup endpoint triggers model loading on the engine.
  - Process endpoint accepts base64 images, validates inputs, forwards to the engine, and returns normalized results.
- Administrative utilities:
  - Corpus summary endpoint reads dataset directory contents and corrections file.
  - Training and lexicon rebuild endpoints require a token header.
- Authentication:
  - Token-based authorization for schema creation/update, training, and lexicon rebuild.

**Section sources**
- [server.ts:156-179](file://server.ts#L156-L179)
- [server.ts:515-524](file://server.ts#L515-L524)
- [server.ts:527-550](file://server.ts#L527-L550)
- [server.ts:554-593](file://server.ts#L554-L593)
- [server.ts:599-679](file://server.ts#L599-L679)
- [server.ts:681-747](file://server.ts#L681-L747)
- [server.ts:750-762](file://server.ts#L750-L762)
- [server.ts:765-956](file://server.ts#L765-L956)

## Architecture Overview
The system separates concerns between the Express API layer and the extraction engine:
- The Express layer handles HTTP routing, input validation, database interactions, and secure file storage.
- The FastAPI engine provides health, warmup, process, train, and lexicon endpoints with its own upload constraints and error handling.

```mermaid
sequenceDiagram
participant Client as "Client"
participant Server as "Express Server"
participant Engine as "FastAPI Engine"
participant FS as "Filesystem"
participant DB as "SQLite"
Client->>Server : POST /api/engine/process {imageBase64, mimeType}
Server->>Server : Validate MIME and base64 payload
Server->>Engine : POST /process (multipart file + schemas_json)
Engine-->>Server : JSON result with fields and metadata
Server->>DB : Insert engine_run record
Server-->>Client : Normalized OCR result
Client->>Server : GET /api/covers/ : filename
Server->>FS : Resolve and serve file from data/covers
FS-->>Server : File bytes
Server-->>Client : Image response
```

**Diagram sources**
- [server.ts:765-956](file://server.ts#L765-L956)
- [engine/api.py:59-91](file://engine/api.py#L59-L91)
- [server.ts:750-762](file://server.ts#L750-L762)

## Detailed Component Analysis

### Cover Image Management
- Save base64 cover image:
  - Validates MIME types against an allowlist (JPEG, PNG, WebP).
  - Strips data URI prefix, decodes base64, enforces maximum size (8 MB), generates a random UUID filename, and ensures the resolved path remains within the covers directory.
  - Writes the buffer to disk and returns a URL path for retrieval.
- Serve stored images:
  - Extracts basename from the filename parameter.
  - Enforces a strict alphanumeric plus limited punctuation regex.
  - Resolves the absolute path and verifies it starts with the covers directory.
  - Returns 404 if the file does not exist; otherwise serves the file.

```mermaid
flowchart TD
Start(["Save Base64 Cover"]) --> ValidateMime["Validate MIME type"]
ValidateMime --> Allowed{"Allowed?"}
Allowed -- No --> ErrorMime["Return unsupported format error"]
Allowed -- Yes --> Decode["Decode base64 and strip data URI"]
Decode --> SizeCheck{"Size <= 8MB?"}
SizeCheck -- No --> ErrorSize["Return size limit error"]
SizeCheck -- Yes --> GenerateName["Generate UUID filename"]
GenerateName --> PathCheck["Resolve path inside covers dir"]
PathCheck --> WriteFile["Write file to disk"]
WriteFile --> ReturnUrl["Return /api/covers/{filename}"]
```

**Diagram sources**
- [server.ts:156-179](file://server.ts#L156-L179)

**Section sources**
- [server.ts:156-179](file://server.ts#L156-L179)
- [server.ts:750-762](file://server.ts#L750-L762)

### OCR Processing Endpoint
- Input validation:
  - Requires imageBase64 and mimeType strings.
  - Normalizes MIME types and restricts to JPEG, PNG, WebP.
  - Validates base64 string length and character set, then decodes and checks final byte size.
- Engine forwarding:
  - Builds a multipart form with the decoded image bytes and active OCR schemas.
  - Calls the engine’s /process endpoint with a timeout derived from configuration.
- Response normalization:
  - Parses engine JSON, validates required fields like confidence.
  - Maps metadata according to the active schema version.
  - Persists engine run details including image dimensions, line count, and evidence.
  - Returns a normalized result to the client.

```mermaid
sequenceDiagram
participant Client as "Client"
participant Server as "Express Server"
participant Engine as "FastAPI Engine"
Client->>Server : POST /api/engine/process {imageBase64, mimeType}
Server->>Server : Validate MIME and base64
Server->>Engine : POST /process (file + schemas_json)
Engine-->>Server : JSON {documentType, title, metadata, confidence, ...}
Server->>Server : Normalize metadata by schema
Server->>Server : Persist engine_run
Server-->>Client : Normalized OCR result
```

**Diagram sources**
- [server.ts:765-956](file://server.ts#L765-L956)
- [engine/api.py:59-91](file://engine/api.py#L59-L91)

**Section sources**
- [server.ts:765-956](file://server.ts#L765-L956)
- [engine/api.py:59-91](file://engine/api.py#L59-L91)

### Configuration and Health Endpoints
- Engine configuration:
  - Returns engine name, device, max dimension, models, concurrency, and timeout.
- Engine warmup:
  - Proxies to the engine’s /warmup endpoint and returns load status and timing.
- Engine corpus summary:
  - Scans dataset directories for .txt files and counts documents per class.
  - Reads corrections file to compute total and pending corrections.

```mermaid
flowchart TD
ConfigReq["GET /api/engine/config"] --> ConfigResp["Return engine config"]
WarmupReq["POST /api/engine/warmup"] --> ProxyWarmup["Proxy to engine /warmup"]
ProxyWarmup --> WarmupResp["Return loaded status and ms"]
CorpusReq["GET /api/engine/corpus"] --> ScanDataset["Scan dataset dirs"]
ScanDataset --> CountDocs["Count .txt files per class"]
CountDocs --> ReadCorrections["Read corrections.jsonl"]
ReadCorrections --> CorpusResp["Return corpus stats"]
```

**Diagram sources**
- [server.ts:515-524](file://server.ts#L515-L524)
- [server.ts:527-550](file://server.ts#L527-L550)
- [server.ts:554-593](file://server.ts#L554-L593)

**Section sources**
- [server.ts:515-524](file://server.ts#L515-L524)
- [server.ts:527-550](file://server.ts#L527-L550)
- [server.ts:554-593](file://server.ts#L554-L593)

### Administrative Utilities and Authentication
- OCR schema management:
  - Create and update endpoints validate schema structure, enforce reserved keys, field types, and option constraints.
  - Require x-training-token header; missing or invalid token returns 403.
- Training and lexicon rebuild:
  - Proxy to engine’s /train and /lexicon endpoints with timeouts and JSON parsing.
  - Mark corrections exported after successful training.

```mermaid
sequenceDiagram
participant Admin as "Admin Client"
participant Server as "Express Server"
participant Engine as "FastAPI Engine"
Admin->>Server : POST /api/ocr/schemas {schema}, x-training-token
Server->>Server : authorizeOcrTraining()
Server->>Server : validateOcrSchemaInput()
Server->>DB : Insert or update schema
Server-->>Admin : Created/Updated schema
Admin->>Server : POST /api/engine/train, x-training-token
Server->>Engine : POST /train {datasetPath}
Engine-->>Server : Training result
Server->>DB : Update exported_at for corrections
Server-->>Admin : Training result
```

**Diagram sources**
- [server.ts:437-451](file://server.ts#L437-L451)
- [server.ts:599-679](file://server.ts#L599-L679)
- [server.ts:681-747](file://server.ts#L681-L747)

**Section sources**
- [server.ts:437-451](file://server.ts#L437-L451)
- [server.ts:599-679](file://server.ts#L599-L679)
- [server.ts:681-747](file://server.ts#L681-L747)

### Security Considerations
- Path traversal protection:
  - Filename is sanitized using basename and a strict regex before resolving paths.
  - Resolved path must start with the configured covers directory.
- MIME type validation:
  - Allowlist enforced for both saving and processing endpoints.
- Size limits:
  - Base64 decoding and buffer checks ensure images do not exceed 8 MB at the API layer.
  - Engine enforces its own upload size limit (12 MB).
- Authentication:
  - Token-based authorization for schema changes, training, and lexicon rebuild.
  - Timing-safe comparison prevents timing attacks.
- Input sanitization:
  - Strict validation for schema fields, keywords, labels, and options.
  - Metadata values validated against known schema keys and types.

**Section sources**
- [server.ts:156-179](file://server.ts#L156-L179)
- [server.ts:750-762](file://server.ts#L750-L762)
- [server.ts:765-956](file://server.ts#L765-L956)
- [server.ts:437-451](file://server.ts#L437-L451)
- [server.ts:333-435](file://server.ts#L333-L435)
- [engine/api.py:24-26](file://engine/api.py#L24-L26)
- [engine/api.py:59-91](file://engine/api.py#L59-L91)

### Rate Limiting, Input Sanitization, and Security Headers
- Rate limiting:
  - No built-in rate limiting middleware is present in the server setup.
- Input sanitization:
  - Extensive validation exists for OCR schemas, metadata, and image payloads.
- Security headers:
  - No explicit security headers (e.g., Helmet) are configured in the server code.

Recommendations for production:
- Add rate limiting middleware to protect sensitive endpoints.
- Integrate security headers middleware to harden responses.
- Ensure CORS is explicitly configured to restrict origins.

**Section sources**
- [server.ts:510-511](file://server.ts#L510-L511)
- [server.ts:333-435](file://server.ts#L333-L435)
- [server.ts:765-956](file://server.ts#L765-L956)

## Dependency Analysis
The server depends on:
- Express for HTTP routing and request handling.
- better-sqlite3 for local database operations.
- Node.js fs and path modules for filesystem access.
- crypto for secure token generation and timing-safe comparisons.
- Environment variables for configuration.

The engine depends on:
- FastAPI for HTTP routing.
- Paddle OCR pipeline for image processing.
- Local filesystem for dataset and model artifacts.

```mermaid
graph LR
Server["Express Server"] --> Express["express"]
Server --> SQLite["better-sqlite3"]
Server --> Crypto["crypto"]
Server --> FS["fs/path"]
Server --> Env["dotenv/env vars"]
Engine["FastAPI Engine"] --> FastAPI["fastapi"]
Engine --> Pipeline["paddle_engine/pipeline"]
Engine --> FS2["fs/path"]
```

**Diagram sources**
- [server.ts:1-12](file://server.ts#L1-L12)
- [engine/api.py:1-21](file://engine/api.py#L1-L21)

**Section sources**
- [server.ts:1-12](file://server.ts#L1-L12)
- [engine/api.py:1-21](file://engine/api.py#L1-L21)

## Performance Considerations
- Engine timeout configuration:
  - Defaults to 120 seconds and can be tuned up to 600 seconds via environment variable.
- Concurrency and device settings:
  - Concurrency is bounded and defaults to single-threaded operation due to PP-OCR session constraints.
- Dataset scanning:
  - Corpus summary scans directories on demand; keep dataset organized to minimize overhead.
- Image processing:
  - Base64 decoding and buffer checks occur before engine calls; ensure clients send appropriately sized images.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- Unsupported image format:
  - Ensure MIME type is JPEG, PNG, or WebP and base64 payload is valid.
- Image too large:
  - Reduce image size below 8 MB at the API layer or 12 MB at the engine layer.
- Invalid filename:
  - Use only allowed characters and ensure the file exists in the covers directory.
- Missing training token:
  - Provide a valid x-training-token header for schema, training, and lexicon endpoints.
- Engine unreachable:
  - Verify ENGINE_URL and network connectivity; check timeouts and error messages.

**Section sources**
- [server.ts:765-956](file://server.ts#L765-L956)
- [server.ts:750-762](file://server.ts#L750-L762)
- [server.ts:437-451](file://server.ts#L437-L451)
- [engine/api.py:59-91](file://engine/api.py#L59-L91)

## Conclusion
The system provides robust endpoints for cover image management, OCR processing, configuration exposure, and administrative utilities. Security measures include path traversal protection, MIME validation, size limits, and token-based authorization. For production deployments, consider adding rate limiting, security headers, and explicit CORS configuration to further harden the API surface.

[No sources needed since this section summarizes without analyzing specific files]