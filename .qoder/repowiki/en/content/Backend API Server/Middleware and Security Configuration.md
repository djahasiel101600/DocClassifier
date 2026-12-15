# Middleware and Security Configuration

<cite>
**Referenced Files in This Document**
- [server.ts](file://server.ts)
- [package.json](file://package.json)
- [Dockerfile](file://Dockerfile)
- [EngineView.tsx](file://src/components/EngineView.tsx)
- [test-api-contract.test.js](file://tests/integration/test-api-contract.test.js)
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
This document explains the Express.js middleware configuration and security measures used by the server, focusing on:
- OCR training token authentication
- Input validation for OCR schemas and binder metadata
- Secure file upload handling for cover images
- CORS posture and request/response pipeline
- Error handling strategies
- Logging mechanisms
- Production deployment guidance, environment variable management, and sensitive data protection

The goal is to help developers understand how requests are processed, secured, validated, and logged, and how to deploy the service safely in production.

## Project Structure
The server is implemented as a single Node.js entry point that initializes Express, configures body parsing, defines routes, performs input validation, interacts with SQLite, and proxies OCR work to an external engine. The frontend UI includes a field for entering the OCR training token when interacting with protected endpoints.

```mermaid
graph TB
Client["Client or Scanner"] --> Express["Express Server<br/>server.ts"]
Express --> BodyParser["Body Parser<br/>express.json limit"]
Express --> Validation["Input Validators<br/>OCR schema and binder metadata"]
Express --> Auth["OCR Training Token Check<br/>authorizeOcrTraining()"]
Express --> DB["SQLite Database<br/>better-sqlite3"]
Express --> Engine["OCR Engine Proxy<br/>ENGINE_URL"]
Express --> FS["Filesystem<br/>covers and dataset"]
Client --> UI["Frontend UI<br/>EngineView.tsx"]
```

**Diagram sources**
- [server.ts:1-80](file://server.ts#L1-L80)
- [server.ts:437-451](file://server.ts#L437-L451)
- [server.ts:510-512](file://server.ts#L510-L512)
- [server.ts:764-956](file://server.ts#L764-L956)
- [EngineView.tsx:840-869](file://src/components/EngineView.tsx#L840-L869)

**Section sources**
- [server.ts:1-80](file://server.ts#L1-L80)
- [package.json:1-44](file://package.json#L1-L44)

## Core Components
- Authentication guard for OCR training operations
- JSON body parser with size limits
- OCR schema validator
- Binder metadata validator
- Cover image upload handler
- OCR processing proxy to the external engine
- File serving for stored cover images
- Environment-driven configuration for timeouts, concurrency, device, models, dataset path, database path, and engine URL

Key responsibilities:
- Enforce secure access to training-related endpoints using a token header
- Validate all incoming payloads before touching the database or filesystem
- Limit memory usage via JSON body size and base64 image checks
- Safely write and serve files within a dedicated directory
- Time out long-running calls to the OCR engine

**Section sources**
- [server.ts:437-451](file://server.ts#L437-L451)
- [server.ts:510-512](file://server.ts#L510-L512)
- [server.ts:333-435](file://server.ts#L333-L435)
- [server.ts:453-508](file://server.ts#L453-L508)
- [server.ts:156-179](file://server.ts#L156-L179)
- [server.ts:764-956](file://server.ts#L764-L956)

## Architecture Overview
The server follows a layered request flow:
1. Request enters Express
2. Global JSON body parser decodes the payload
3. Route handlers validate inputs
4. Protected routes require the OCR training token
5. Handlers interact with SQLite and optionally call the OCR engine
6. Responses are returned with consistent error shapes

```mermaid
sequenceDiagram
participant C as "Client"
participant E as "Express App"
participant V as "Validators"
participant A as "Auth Guard"
participant D as "SQLite"
participant G as "OCR Engine"
C->>E : POST /api/ocr/schemas
E->>V : validateOcrSchemaInput(body)
V-->>E : normalized schema or error
E->>A : authorizeOcrTraining(req)
A-->>E : true or 403/503
E->>D : INSERT ocr_document_schemas
D-->>E : row id
E-->>C : 201 created schema
C->>E : POST /api/engine/process
E->>V : validateBase64Image(imageBase64,mimeType)
V-->>E : ok or 400
E->>G : POST /process (form + schemas)
G-->>E : result or error
E->>D : INSERT engine_runs
E-->>C : classification result
```

**Diagram sources**
- [server.ts:599-634](file://server.ts#L599-L634)
- [server.ts:437-451](file://server.ts#L437-L451)
- [server.ts:764-956](file://server.ts#L764-L956)

## Detailed Component Analysis

### OCR Training Token Authentication
- The server reads `OCR_TRAINING_TOKEN` from environment variables.
- Protected routes check the `x-training-token` header.
- If the token is not configured, training endpoints return 503.
- If the token is missing or invalid, endpoints return 403.
- Comparison uses constant-time comparison to mitigate timing attacks.

```mermaid
flowchart TD
Start(["Request to protected route"]) --> ReadEnv["Read OCR_TRAINING_TOKEN"]
ReadEnv --> HasToken{"Token configured?"}
HasToken --> |No| Disabled["Return 503 disabled"]
HasToken --> |Yes| ReadHeader["Read x-training-token"]
ReadHeader --> Compare["Constant-time compare"]
Compare --> Match{"Match?"}
Match --> |No| Forbidden["Return 403 invalid token"]
Match --> |Yes| Proceed["Continue to handler"]
```

**Diagram sources**
- [server.ts:437-451](file://server.ts#L437-L451)

**Section sources**
- [server.ts:437-451](file://server.ts#L437-L451)

### Input Validation Middleware
There is no global Express middleware for validation; instead, each route validates its own inputs. Two central validators are reused across routes:

- OCR schema validator enforces:
  - Document type format and reserved built-in types
  - Display name and description length constraints
  - Detection keyword list rules
  - Field definitions including key naming, label, type, required flag, help text, and select options
- Binder metadata validator ensures:
  - Required fields per schema version
  - Known keys only
  - Type-specific validation for select, boolean, number
  - Length limits and presence requirements

```mermaid
flowchart TD
SchemaStart(["POST /api/ocr/schemas"]) --> Parse["Parse documentType and body"]
Parse --> Validate["validateOcrSchemaInput()"]
Validate --> Valid{"Valid?"}
Valid --> |No| BadReq["Return 400 with message"]
Valid --> |Yes| Persist["INSERT schema row"]
Persist --> Created["Return 201 created"]
BinderStart(["POST /api/binders/batch"]) --> Meta["Extract documentType, schemaVersion, metadata"]
Meta --> ValidateBinder["validateBinderMetadata(...)"]
ValidateBinder --> BinderValid{"Valid?"}
BinderValid --> |No| BinderBad["Return 400 with message"]
BinderValid --> |Yes| Save["Persist binder rows"]
Save --> BinderCreated["Return 201 created"]
```

**Diagram sources**
- [server.ts:333-435](file://server.ts#L333-L435)
- [server.ts:453-508](file://server.ts#L453-L508)
- [server.ts:599-634](file://server.ts#L599-L634)
- [server.ts:1405-1522](file://server.ts#L1405-L1522)

**Section sources**
- [server.ts:333-435](file://server.ts#L333-L435)
- [server.ts:453-508](file://server.ts#L453-L508)

### File Upload Security
Cover images are accepted as base64-encoded strings in JSON bodies rather than multipart uploads. Security controls include:
- Allowed MIME types restricted to JPEG, PNG, and WebP
- Base64 prefix stripping and regex validation
- Size checks at both string and decoded buffer levels
- Randomized filenames scoped to a dedicated covers directory
- Path traversal prevention by validating resolved paths
- Safe static serving through a dedicated endpoint that validates filenames

```mermaid
flowchart TD
UploadStart(["POST /api/engine/process"]) --> Extract["Extract imageBase64 and mimeType"]
Extract --> Normalize["Normalize MIME type"]
Normalize --> Allowed{"Allowed MIME?"}
Allowed --> |No| RejectMime["Return 400 unsupported MIME"]
Allowed --> |Yes| Strip["Strip data: URI prefix"]
Strip --> Regex["Validate base64 regex and length"]
Regex --> Buffer["Decode to Buffer"]
Buffer --> SizeCheck{"Buffer size <= 8MB?"}
SizeCheck --> |No| RejectSize["Return 400 too large"]
SizeCheck --> |Yes| Save["saveBase64CoverImage()"]
Save --> Serve["GET /api/covers/:filename"]
```

**Diagram sources**
- [server.ts:156-179](file://server.ts#L156-L179)
- [server.ts:764-956](file://server.ts#L764-L956)
- [server.ts:749-762](file://server.ts#L749-L762)

**Section sources**
- [server.ts:156-179](file://server.ts#L156-L179)
- [server.ts:749-762](file://server.ts#L749-L762)
- [server.ts:764-956](file://server.ts#L764-L956)

### CORS Configuration
The server does not configure explicit CORS headers. It relies on Express defaults and any reverse proxy or container network policy to control cross-origin access. For production deployments behind a reverse proxy, set CORS policies at the proxy layer.

[No sources needed since this section provides general guidance]

### Request/Response Processing Pipeline
- JSON body parsing is enabled globally with a 15 MB limit.
- Each route validates inputs early and returns structured errors.
- OCR processing routes time out calls to the engine and map timeout errors to appropriate HTTP status codes.
- Successful responses normalize engine outputs and persist relevant audit data.

```mermaid
sequenceDiagram
participant R as "Route Handler"
participant P as "Parser"
participant V as "Validator"
participant O as "OCR Engine"
participant S as "SQLite"
R->>P : parse JSON body
P-->>R : req.body
R->>V : validate inputs
V-->>R : ok or 400
R->>O : POST process with form + schemas
O-->>R : result or error
R->>S : INSERT engine_runs
R-->>Client : normalized response
```

**Diagram sources**
- [server.ts:510-512](file://server.ts#L510-L512)
- [server.ts:764-956](file://server.ts#L764-L956)

**Section sources**
- [server.ts:510-512](file://server.ts#L510-L512)
- [server.ts:764-956](file://server.ts#L764-L956)

### Error Handling Strategies
- Validation failures return 400 with descriptive messages.
- Missing or invalid tokens return 403; disabled training returns 503.
- External engine errors return 502; timeouts return 504.
- Database and filesystem errors are caught and converted into user-friendly JSON errors.
- Batch operations use transactions to ensure consistency.

```mermaid
flowchart TD
Handler(["Route handler"]) --> TryBlock["Try block"]
TryBlock --> Success{"Success?"}
Success --> |Yes| Ok["Return success payload"]
Success --> |No| Catch["Catch error"]
Catch --> Classify{"Error type"}
Classify --> |Timeout| TimeoutResp["Return 504 with timeout message"]
Classify --> |Validation| BadRequest["Return 400 with message"]
Classify --> |External| BadGateway["Return 502 with detail"]
Classify --> |Other| Internal["Return 500 with message"]
```

**Diagram sources**
- [server.ts:764-956](file://server.ts#L764-L956)
- [server.ts:1405-1522](file://server.ts#L1405-L1522)

**Section sources**
- [server.ts:764-956](file://server.ts#L764-L956)
- [server.ts:1405-1522](file://server.ts#L1405-L1522)

### Logging Mechanisms
- Minimal logging is present:
  - Startup log line prints the listening port and engine URL.
  - Duplicate batch check logs errors to console.
- No structured logger or request ID middleware is configured.
- For production, consider adding a request logger and centralized error aggregation.

**Section sources**
- [server.ts:2412-2417](file://server.ts#L2412-L2417)
- [server.ts:1399-1403](file://server.ts#L1399-L1403)

### Frontend Integration for OCR Training Token
The UI exposes a field for entering the OCR training token. The token is sent only with save, train, and rebuild requests.

**Section sources**
- [EngineView.tsx:840-869](file://src/components/EngineView.tsx#L840-L869)

## Dependency Analysis
- Express is used for routing and middleware.
- better-sqlite3 provides synchronous database access.
- dotenv loads environment variables.
- The server communicates with an external OCR engine over HTTP.

```mermaid
graph LR
Express["Express"] --> Routes["Route Handlers"]
Routes --> DB["better-sqlite3"]
Routes --> Engine["HTTP OCR Engine"]
Routes --> FS["Node fs"]
Dotenv["dotenv"] --> Config["Environment Config"]
Config --> Routes
```

**Diagram sources**
- [package.json:16-31](file://package.json#L16-L31)
- [server.ts:1-12](file://server.ts#L1-L12)
- [server.ts:17-42](file://server.ts#L17-L42)

**Section sources**
- [package.json:16-31](file://package.json#L16-L31)
- [server.ts:1-12](file://server.ts#L1-L12)
- [server.ts:17-42](file://server.ts#L17-L42)

## Performance Considerations
- JSON body limit is set to 15 MB to accommodate large payloads.
- OCR engine calls are bounded by configurable timeouts.
- Concurrency and model selection are controlled via environment variables.
- Cover image decoding and size checks prevent excessive memory usage.
- Dataset scanning is done on demand to avoid caching stale counts.

Recommendations:
- Keep `ENGINE_REQUEST_TIMEOUT_MS` aligned with expected OCR latency.
- Use `ENGINE_CONCURRENCY` conservatively on CPU-only hosts.
- Monitor disk I/O for dataset and corrections file growth.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- 503 “OCR training changes are disabled”: Set `OCR_TRAINING_TOKEN` in the environment.
- 403 “A valid OCR training token is required”: Ensure the client sends the correct `x-training-token` header.
- 400 validation errors: Check document type format, field keys, labels, types, and option lists.
- 400 image errors: Verify MIME type, base64 encoding, and size under 8 MB.
- 502 engine errors: Confirm `ENGINE_URL` is reachable and returns valid JSON.
- 504 timeout: Increase `ENGINE_REQUEST_TIMEOUT_MS` or optimize the OCR workload.

Environment variables used by the server:
- `PORT`: HTTP port
- `NODE_ENV`: Environment mode
- `DB_PATH`: SQLite database path
- `DATASET_DIR`: Dataset directory path
- `ENGINE_URL`: OCR engine base URL
- `ENGINE_REQUEST_TIMEOUT_MS`: Timeout for engine calls
- `ENGINE_MAX_DIMENSION`, `ENGINE_CONCURRENCY`, `ENGINE_DEVICE`, `ENGINE_DET_MODEL`, `ENGINE_REC_MODEL`: OCR engine tuning
- `OCR_TRAINING_TOKEN`: Secret token for training endpoints

Production deployment checklist:
- Run behind a reverse proxy that enforces HTTPS and CORS policies.
- Store secrets in a secure secret manager; do not hardcode tokens.
- Restrict filesystem permissions for `data/covers` and dataset directories.
- Enable structured logging and metrics collection.
- Back up the SQLite database and dataset regularly.

**Section sources**
- [server.ts:17-42](file://server.ts#L17-L42)
- [server.ts:437-451](file://server.ts#L437-L451)
- [server.ts:764-956](file://server.ts#L764-L956)
- [Dockerfile:20-43](file://Dockerfile#L20-L43)
- [test-api-contract.test.js:13-23](file://tests/integration/test-api-contract.test.js#L13-L23)

## Conclusion
The server implements strong input validation, token-based authorization for training endpoints, safe file handling, and robust error mapping. While CORS is not explicitly configured, it can be enforced at the reverse proxy layer. For production, add structured logging, secure secret management, and strict proxy-level security policies to complement the application-level safeguards already in place.