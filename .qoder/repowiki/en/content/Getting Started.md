# Getting Started

<cite>
**Referenced Files in This Document**
- [README.md](file://README.md)
- [package.json](file://package.json)
- [compose.yaml](file://compose.yaml)
- [Dockerfile.engine](file://Dockerfile.engine)
- [Dockerfile](file://Dockerfile)
- [engine/requirements.txt](file://engine/requirements.txt)
- [engine/app.py](file://engine/app.py)
- [server.ts](file://server.ts)
- [migrate.ts](file://migrate.ts)
- [.env.example](file://.env.example)
</cite>

## Table of Contents
1. [Introduction](#introduction)
2. [Prerequisites](#prerequisites)
3. [Project Structure](#project-structure)
4. [Local Development Setup](#local-development-setup)
5. [Environment Configuration](#environment-configuration)
6. [Database Migration](#database-migration)
7. [Docker Compose Deployment](#docker-compose-deployment)
8. [Warmup and Offline-First Design](#warmup-and-offline-first-design)
9. [Initial Usage](#initial-usage)
10. [Troubleshooting Guide](#troubleshooting-guide)
11. [Verification Checklist](#verification-checklist)
12. [Conclusion](#conclusion)

## Introduction

DocClassifier is a local full-stack binder registry with a native cover reader. A records-room staff member scans a binder cover, the extraction engine reads printed text using PaddleOCR 3.x, deterministic rules derive filing fields, and anything the engine cannot prove is sent to a review queue with recognized boxes shown to the clerk.

The read path has no language model. Recognition comes from PP-OCRv5 detection and recognition, document orientation classification, and textline orientation. Extraction uses rules plus line geometry. Corrections made by clerks are stored and folded back into the classifier and re-spacing lexicon.

This guide covers prerequisites, local development, Docker Compose deployment, environment configuration, database migration, warmup, offline-first behavior, initial usage, troubleshooting, and verification.

## Prerequisites

Install these tools before starting:

| Requirement | Version | Purpose |
|---|---:|---|
| Node.js | 20+ | Runs the application build, migrations, and server |
| Python | 3.11+ | Runs the extraction engine and its dependencies |
| uvicorn | Installed through `engine/requirements.txt` | Starts the FastAPI engine |
| Docker Desktop | Windows 11 / WSL2 or compatible host | Builds and runs both services |
| x86_64 host | Required for Docker Compose | Paddle CPU wheels are manylinux x86_64 only |
| External network | Named `office-network` by default | Shared network used by Compose; override with `DOCKER_NETWORK` |

The engine depends on PaddlePaddle and PaddleOCR 3.x. On Linux, install the CPU-only PaddlePaddle wheel if the default installation pulls CUDA libraries. The project pins `paddleocr>=3.3,<3.4` and deliberately targets the 3.3 line verified against CPU covers.

**Section sources**
- [README.md:54-81](file://README.md#L54-L81)
- [engine/requirements.txt:1-29](file://engine/requirements.txt#L1-L29)
- [compose.yaml:96-108](file://compose.yaml#L96-L108)

## Project Structure

The repository separates the extraction engine from the application:

```mermaid
graph TB
subgraph "Application"
App["Node server<br/>Express + SQLite"]
UI["React frontend"]
Migrations["Schema migrations"]
end
subgraph "Engine"
EngineApp["FastAPI entry point"]
OCR["PaddleOCR PP-OCRv5"]
Rules["Classification and extraction rules"]
end
subgraph "Storage"
DB[("SQLite database")]
Dataset["dataset folder"]
Lexicon["Lexicon and trained models"]
end
UI --> App
App --> Migrations
App --> DB
App --> Dataset
App --> |"HTTP"| EngineApp
EngineApp --> OCR
EngineApp --> Rules
EngineApp --> Dataset
EngineApp --> Lexicon
```

**Diagram sources**
- [server.ts:51-64](file://server.ts#L51-L64)
- [engine/app.py:1-27](file://engine/app.py#L1-L27)
- [compose.yaml:3-93](file://compose.yaml#L3-L93)

Key responsibilities:

- The Node application serves the UI, stores binders and OCR metadata in SQLite, validates inputs, and calls the engine over HTTP.
- The Python engine loads PaddleOCR, performs OCR, applies deterministic rules, trains the classifier, and rebuilds the lexicon.
- Migrations create and evolve schema tables.
- The dataset folder holds per-document-type transcripts and corrections.
- Docker Compose builds two images and connects them through an external network.

**Section sources**
- [server.ts:1-113](file://server.ts#L1-L113)
- [engine/app.py:1-27](file://engine/app.py#L1-L27)
- [migrate.ts:1-45](file://migrate.ts#L1-L45)
- [compose.yaml:1-108](file://compose.yaml#L1-L108)

## Local Development Setup

Run the engine and application in separate terminals.

### Step 1: Start the extraction engine

Open the first terminal and run the Python engine:

1. Create and activate a virtual environment.
2. Install engine requirements.
3. Copy `.env.example` to `.env` if it does not exist.
4. Start the FastAPI server on `127.0.0.1:8100`.

The engine entry point loads environment variables before importing routers, so `ENGINE_*` values are available when the engine singleton is built.

### Step 2: Start the application

Open the second terminal and run the Node application:

1. Install Node dependencies.
2. Run the database migration.
3. Start the development server.

The application builds TypeScript, bundles the server, builds the frontend, and starts the Express server.

### Step 3: Open the interface

Open `http://127.0.0.1:3000`. The Batch Scanner page exposes a **Preload** button that calls the engine warmup endpoint before scanning the first cover of a shift.

```mermaid
sequenceDiagram
participant User as "Browser"
participant App as "Node server"
participant Engine as "FastAPI engine"
participant OCR as "PaddleOCR"
User->>App : "GET http : //127.0.0.1 : 3000"
App-->>User : "Frontend"
User->>App : "POST /api/engine/warmup"
App->>Engine : "POST /warmup"
Engine->>OCR : "Load PP-OCRv5 sessions"
OCR-->>Engine : "Ready"
Engine-->>App : "Warmup result"
App-->>User : "Warmup response"
```

**Diagram sources**
- [server.ts:526-550](file://server.ts#L526-L550)
- [engine/app.py:1-27](file://engine/app.py#L1-L27)

**Section sources**
- [README.md:54-81](file://README.md#L54-L81)
- [package.json:6-15](file://package.json#L6-L15)
- [engine/app.py:1-27](file://engine/app.py#L1-L27)

## Environment Configuration

Copy `.env.example` to `.env` and adjust values for your environment.

| Variable | Default | Meaning |
|---|---|---|
| `DOCKER_NETWORK` | `office-network` | External shared network name for Docker Compose |
| `ENGINE_URL` | `http://127.0.0.1:8100` | Where the engine lives |
| `ENGINE_REQUEST_TIMEOUT_MS` | `120000` | Per-cover timeout clamped between 10 seconds and 600 seconds |
| `ENGINE_MAX_DIMENSION` | `1600` | Longest side handed to the reader |
| `ENGINE_CONCURRENCY` | `1` | Covers in flight; Paddle sessions are not thread-safe |
| `ENGINE_DEVICE` | `cpu` | Reported device value |
| `ENGINE_DET_MODEL` | `PP-OCRv5_mobile_det` | Detection model |
| `ENGINE_REC_MODEL` | `PP-OCRv5_mobile_rec` | Recognition model |
| `ENGINE_MKLDNN` | `0` | oneDNN acceleration flag |
| `DATASET_DIR` | `./dataset` | Folder containing transcripts and corrections |
| `OCR_TRAINING_TOKEN` | unset | Enables schema, train, and lexicon writes |
| `PORT` | `3000` | Application port |
| `DB_PATH` | `./data/docclassifier.db` | SQLite database path |

The application validates `ENGINE_REQUEST_TIMEOUT_MS` at startup and throws if it is not a safe integer between 1000 and 600000. Other engine settings are bounded or defaulted where appropriate.

For fully offline development without Paddle installed, set `ENGINE_FAKE=1` and optionally `ENGINE_FAKE_ROWS` to a fixture file. In this mode, the rule stack runs against a fake engine that returns committed line sets.

**Section sources**
- [.env.example:1-76](file://.env.example#L1-L76)
- [server.ts:17-42](file://server.ts#L17-L42)
- [README.md:83-94](file://README.md#L83-L94)

## Database Migration

The application uses SQLite. Migrations create the schema and track applied versions.

### Manual migration

Run the migration script before starting the application:

```powershell
npm run migrate
```

The migration script:

1. Loads environment variables.
2. Resolves the database path from `DB_PATH`, falling back to `data/docclassifier.db`.
3. Creates the data directory.
4. Opens the database with WAL journaling and foreign keys enabled.
5. Creates the `schema_migrations` table.
6. Applies each migration once.
7. Records each applied migration ID.
8. Closes the database.

### Automatic migration at startup

The running server also applies migrations on startup. It creates the same `schema_migrations` table and applies the initial schema, OCR document schemas, engine runs, and field corrections migrations if they have not already been recorded.

```mermaid
flowchart TD
Start(["Migration start"]) --> LoadEnv["Load .env"]
LoadEnv --> ResolvePath["Resolve DB_PATH"]
ResolvePath --> EnsureDir["Create data directory"]
EnsureDir --> OpenDB["Open SQLite with WAL and foreign keys"]
OpenDB --> CreateTable["Create schema_migrations table"]
CreateTable --> CheckMigrations{"Migration already applied?"}
CheckMigrations --> |No| ApplyMigration["Run migration up function"]
CheckMigrations --> |Yes| SkipMigration["Skip migration"]
ApplyMigration --> RecordMigration["Record migration ID"]
RecordMigration --> NextMigration{"More migrations?"}
SkipMigration --> NextMigration
NextMigration --> |Yes| CheckMigrations
NextMigration --> |No| CloseDB["Close database"]
CloseDB --> End(["Migration complete"])
```

**Diagram sources**
- [migrate.ts:1-45](file://migrate.ts#L1-L45)
- [server.ts:74-113](file://server.ts#L74-L113)

**Section sources**
- [migrate.ts:1-45](file://migrate.ts#L1-L45)
- [server.ts:74-113](file://server.ts#L74-L113)

## Docker Compose Deployment

Docker Compose builds and runs two services:

- `docclassifier`: the Node application.
- `docclassifier-engine`: the Python extraction engine.

### Prerequisites for Compose

- Docker Desktop on Windows 11 / WSL2, or Docker Engine with the Compose v2 plugin.
- An x86_64 host because Paddle CPU wheels are manylinux x86_64 only.
- An external network named `office-network`, or set `DOCKER_NETWORK` to match your existing network.
- A Cloudflare tunnel container already joined to that network.

### Build and start

```powershell
docker network inspect office-network
docker compose up -d --build
docker compose ps
```

The application service exposes port 3000 internally and depends on the engine health check. The engine service exposes port 8100 internally and waits for Paddle import and session build before `/health` responds.

### Network and access

Neither service publishes a host port by default. The Node process reaches the engine at `http://docclassifier-engine:8100`. Add the public hostname in Cloudflare Zero Trust pointing at `http://docclassifier:3000`. If you need plain LAN access instead of the tunnel, add `ports: ["3000:3000"]` to the `docclassifier` service.

### Volumes

| Volume | Purpose |
|---|---|
| `docclassifier-data` | SQLite database and uploaded covers |
| `docclassifier-engine-models` | Trained classifier artifacts |
| `docclassifier-engine-lexicon` | Re-spacing vocabulary |

The `./dataset` folder is bind-mounted into both services. The Node process appends `corrections.jsonl`; the engine reads it. Back up volumes before upgrading or removing the deployment, because `docker compose down -v` destroys them.

### Model weights

Model weights are baked into the engine image at build time. A records-room box has no route to the internet, so a first-run download would be a hard failure rather than a slow start. The cache is written to `PADDLE_PDX_CACHE_HOME`, which defaults to `/home/engine/.paddlex`, so it is visible to the unprivileged `engine` user at request time. Expect roughly 1.5 GB for the engine image and a 15–20 minute first build that needs internet for pip and the weight download.

```mermaid
graph TB
subgraph "Compose Services"
App["docclassifier<br/>port 3000 internal"]
Engine["docclassifier-engine<br/>port 8100 internal"]
end
subgraph "Volumes"
Data["docclassifier-data"]
Models["docclassifier-engine-models"]
Lexicon["docclassifier-engine-lexicon"]
end
subgraph "Host"
Dataset["./dataset"]
Network["office-network"]
end
App --> |"HTTP"| Engine
App --> Data
App --> Dataset
Engine --> Dataset
Engine --> Models
Engine --> Lexicon
App --> Network
Engine --> Network
```

**Diagram sources**
- [compose.yaml:3-108](file://compose.yaml#L3-L108)
- [Dockerfile.engine:1-64](file://Dockerfile.engine#L1-L64)

**Section sources**
- [README.md:96-137](file://README.md#L96-L137)
- [compose.yaml:1-108](file://compose.yaml#L1-L108)
- [Dockerfile.engine:1-64](file://Dockerfile.engine#L1-L64)

## Warmup and Offline-First Design

The first engine start downloads the PP-OCRv5 weights to `~/.paddlex/official_models`. After that, the engine is fully offline.

The application exposes `/api/engine/warmup`. The Batch Scanner page calls this endpoint so model loading happens before the first cover of a shift. The Node server forwards the call to the engine’s `/warmup` endpoint and returns the engine’s JSON response.

The engine image explicitly warms the model cache during build. The warm-up step runs as root, but `PADDLE_PDX_CACHE_HOME` is set so the cache lands under the `engine` user’s home directory. The runtime user is switched to `engine` before the service starts.

```mermaid
stateDiagram-v2
[*] --> ImageBuild
ImageBuild --> CachePopulated : "Download PP-OCRv5 weights"
CachePopulated --> ServiceStart : "Cache present under PADDLE_PDX_CACHE_HOME"
ServiceStart --> Ready : "Paddle import and session build"
Ready --> Scanning : "POST /api/engine/warmup"
Scanning --> Ready : "Models loaded"
```

**Diagram sources**
- [Dockerfile.engine:39-54](file://Dockerfile.engine#L39-L54)
- [server.ts:526-550](file://server.ts#L526-L550)
- [README.md:80-81](file://README.md#L80-L81)

Because the weights are baked into the image and the cache is pre-populated, a records-room machine without internet can still scan covers after the first successful build.

**Section sources**
- [README.md:80-81](file://README.md#L80-L81)
- [Dockerfile.engine:39-64](file://Dockerfile.engine#L39-L64)
- [server.ts:526-550](file://server.ts#L526-L550)

## Initial Usage

After setup, use the following workflow:

1. Verify the engine is reachable.
2. Run the warmup endpoint.
3. Scan or upload a binder cover.
4. Review results and correct fields if needed.
5. Optionally refine the classifier and rebuild the lexicon.

### First-time scanning

- Open the Batch Scanner page.
- Click **Preload** to call `/api/engine/warmup`.
- Upload or scan a cover.
- The engine returns fields, confidence, and review reasons.
- Anything uncertain goes to the review queue.

### Learning loop

Every correction becomes training data on the same request that updates the binder:

1. A correction updates binder columns, inserts a row into `field_corrections`, and appends to `dataset/corrections.jsonl`.
2. The Engine & Learning page shows corpus size and pending corrections.
3. Refine classifier calls `POST /api/engine/train`.
4. Rebuild lexicon calls `POST /api/engine/lexicon`.

Both write endpoints require `OCR_TRAINING_TOKEN`. The browser sends the token only with those requests and does not store it.

### Dataset layout

Place one folder per document type under `dataset`. Each image should have a UTF-8 transcript sidecar. Supported built-in types include `REPORT_CHECK_ISSUED`, `REPORT_LIQUIDATION`, `REPORT_ADA`, `EQUIPMENT_MONTHLY`, `FUEL_TRIP_TICKET`, and `CONSTRUCTION_PROJECT`. Custom document types are matched by configured `detectionKeywords`. Without a keyword match, the engine returns `UNKNOWN` and sends the item to review.

**Section sources**
- [README.md:139-185](file://README.md#L139-L185)
- [server.ts:681-747](file://server.ts#L681-L747)

## Troubleshooting Guide

### Engine does not start

Check the following:

- Python 3.11+ is installed.
- The virtual environment is activated.
- `engine/requirements.txt` was installed.
- `.env` exists and contains required values.
- Port 8100 is free.
- `uvicorn engine.app:app` is running.

If Paddle fails to import, verify the CPU-only installation on Linux and confirm the pinned versions in `engine/requirements.txt`.

### Application reports “Unable to reach the engine”

Confirm:

- `ENGINE_URL` points to the running engine.
- The engine is healthy at its `/health` endpoint.
- The Node server and engine share the same host in local development.
- In Docker Compose, the engine service is healthy before the application starts.

### Timeout errors

`ENGINE_REQUEST_TIMEOUT_MS` is validated between 1000 and 600000 milliseconds. If training or lexicon rebuild times out, increase the timeout carefully and monitor engine logs. The application distinguishes timeout errors from other connection failures.

### Docker Compose fails to start

Verify:

- Docker Desktop or Docker Engine with Compose v2 is installed.
- The host is x86_64.
- The external network exists or `DOCKER_NETWORK` matches your network.
- The engine image built successfully.
- The engine health check passes within the 90-second start period.

### Model cache not found

The engine image sets `PADDLE_PDX_CACHE_HOME` to `/home/engine/.paddlex`. If the cache is missing at runtime, rebuild the engine image so the warm-up step populates the cache. Do not expect a first-run download on an air-gapped records-room machine.

### Training endpoints return unauthorized

Set `OCR_TRAINING_TOKEN` in `.env` before starting the server. Without it, schema creation, classifier refinement, and lexicon rebuilding return unauthorized responses.

### OneDNN crashes on Windows

`ENGINE_MKLDNN` defaults to `0` because the PP-OCRv5 detection graph can fail in Paddle’s PIR executor on the Windows CPU build. Leave it off unless you have confirmed stability on your platform.

**Section sources**
- [README.md:54-94](file://README.md#L54-L94)
- [README.md:96-137](file://README.md#L96-L137)
- [server.ts:17-42](file://server.ts#L17-L42)
- [server.ts:437-450](file://server.ts#L437-L450)
- [engine/requirements.txt:1-29](file://engine/requirements.txt#L1-L29)
- [Dockerfile.engine:7-15](file://Dockerfile.engine#L7-L15)

## Verification Checklist

Use these steps to confirm a working installation.

| Step | Command or Action | Expected Result |
|---|---|---|
| Python engine | `uvicorn engine.app:app --host 127.0.0.1 --port 8100` | Engine starts and `/health` responds |
| Node dependencies | `npm install` | Dependencies installed |
| Database migration | `npm run migrate` | SQLite database created and migrations applied |
| Application server | `npm run dev` | Server starts on port 3000 |
| Frontend | Open `http://127.0.0.1:3000` | Interface loads |
| Engine config | GET `/api/engine/config` | Returns engine, device, models, concurrency, and timeout |
| Warmup | POST `/api/engine/warmup` | Returns engine warmup result |
| Corpus info | GET `/api/engine/corpus` | Returns dataset statistics |
| Docker Compose | `docker compose up -d --build` | Both services start |
| Compose status | `docker compose ps` | Services are running and healthy |
| Offline engine | Set `ENGINE_FAKE=1` | Rule stack runs without Paddle |

**Section sources**
- [README.md:54-81](file://README.md#L54-L81)
- [README.md:96-108](file://README.md#L96-L108)
- [server.ts:515-524](file://server.ts#L515-L524)
- [server.ts:554-593](file://server.ts#L554-L593)
- [compose.yaml:38-92](file://compose.yaml#L38-L92)

## Conclusion

DocClassifier combines a Node application, a Python extraction engine, SQLite, and PaddleOCR 3.x. Local development requires separate terminals for the engine and application. Docker Compose deploys both services with persistent volumes and an external network. Environment variables control engine behavior, timeouts, models, dataset location, and training access. The warmup endpoint and baked-in model cache support an offline-first workflow. Use the verification checklist to confirm installation, then scan covers, review uncertain results, and optionally refine the classifier and lexicon.