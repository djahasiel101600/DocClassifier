# Deployment and Configuration

<cite>
**Referenced Files in This Document**
- [Dockerfile](file://Dockerfile)
- [Dockerfile.engine](file://Dockerfile.engine)
- [compose.yaml](file://compose.yaml)
- [.dockerignore](file://.dockerignore)
- [server.ts](file://server.ts)
- [engine/app.py](file://engine/app.py)
- [engine/api.py](file://engine/api.py)
- [engine/paddle_engine.py](file://engine/paddle_engine.py)
- [engine/requirements.txt](file://engine/requirements.txt)
- [package.json](file://package.json)
- [README.md](file://README.md)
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
This document provides production-ready deployment guidance for the DocClassifier application. It covers Docker containerization, environment configuration, Docker Compose orchestration, persistent volumes, networking, performance tuning, monitoring, backup procedures, scaling considerations, and troubleshooting strategies. The system consists of:
- A Node.js Express server that serves the UI and API.
- A Python FastAPI extraction engine running PaddleOCR (PP-OCRv5) on CPU.
- Persistent storage for the SQLite database, uploaded cover images, trained classifier artifacts, and a re-spacing lexicon.
- An external shared network used by an edge proxy such as Cloudflare Zero Trust.

## Project Structure
The repository contains two containerized services and supporting assets:
- Application service built from `Dockerfile`.
- Engine service built from `Dockerfile.engine`.
- Orchestration via `compose.yaml`, including health checks, volumes, and networking.
- Environment variables are defined in compose and consumed by both services.

```mermaid
graph TB
subgraph "Compose Services"
APP["docclassifier<br/>Node Express"]
ENG["docclassifier-engine<br/>Python FastAPI + PaddleOCR"]
end
subgraph "Persistent Volumes"
VOL_DB["docclassifier-data<br/>SQLite + covers"]
VOL_MODELS["docclassifier-engine-models<br/>trained artifacts"]
VOL_LEX["docclassifier-engine-lexicon<br/>re-spacing vocabulary"]
BIND_DATASET["./dataset<br/>corrections.jsonl + corpus"]
end
subgraph "Network"
NET["office-network<br/>external"]
end
APP --> |HTTP /api/engine/*| ENG
APP -.->|bind mount| BIND_DATASET
ENG -.->|bind mount| BIND_DATASET
APP -.->|volume| VOL_DB
ENG -.->|volume| VOL_MODELS
ENG -.->|volume| VOL_LEX
APP --- NET
ENG --- NET
```

**Diagram sources**
- [compose.yaml:1-108](file://compose.yaml#L1-L108)
- [Dockerfile:1-43](file://Dockerfile#L1-L43)
- [Dockerfile.engine:1-64](file://Dockerfile.engine#L1-L64)

**Section sources**
- [compose.yaml:1-108](file://compose.yaml#L1-L108)
- [Dockerfile:1-43](file://Dockerfile#L1-L43)
- [Dockerfile.engine:1-64](file://Dockerfile.engine#L1-L64)

## Core Components
- Application service (Node):
  - Serves the frontend and REST API.
  - Reads environment variables for port, database path, dataset directory, engine URL, timeouts, OCR model settings, and training token.
  - Proxies OCR processing to the engine and manages schema migrations and SQLite with WAL mode.
- Engine service (Python):
  - Exposes `/health`, `/warmup`, `/process`, `/train`, and `/lexicon`.
  - Uses PaddleOCR PP-OCRv5 on CPU; models are baked into the image at build time.
  - Supports optional MKLDNN acceleration via `ENGINE_MKLDNN`.

Key runtime behaviors:
- The app validates and bounds engine-related parameters at startup.
- The engine lazily loads PaddleOCR; warmup preloads models to avoid first-request latency.
- Health checks ensure readiness before traffic is routed.

**Section sources**
- [server.ts:17-76](file://server.ts#L17-L76)
- [engine/app.py:1-27](file://engine/app.py#L1-L27)
- [engine/api.py:28-126](file://engine/api.py#L28-L126)
- [engine/paddle_engine.py:115-196](file://engine/paddle_engine.py#L115-L196)

## Architecture Overview
The deployment uses two containers communicating over a private Docker network. The Node app exposes only internal ports; an external reverse proxy (e.g., Cloudflare tunnel) terminates TLS and forwards to the app.

```mermaid
sequenceDiagram
participant Client as "Client Browser"
participant Proxy as "Cloudflare Tunnel"
participant App as "docclassifier (Node)"
participant Engine as "docclassifier-engine (Python)"
participant FS as "Volumes & Dataset"
Client->>Proxy : HTTPS request
Proxy->>App : HTTP : 3000
App->>Engine : POST /api/engine/process
Engine-->>App : OCR result JSON
App-->>Proxy : API response
Note over App,FS : Writes covers and corrections.jsonl
Note over Engine,FS : Reads dataset, writes models/lexicon
```

**Diagram sources**
- [compose.yaml:1-108](file://compose.yaml#L1-L108)
- [server.ts:764-800](file://server.ts#L764-L800)
- [engine/api.py:59-91](file://engine/api.py#L59-L91)

## Detailed Component Analysis

### Docker Build and Runtime
- Application image:
  - Multi-stage build using Node 22 slim.
  - Installs toolchain for native modules, builds assets, prunes dev dependencies, runs as non-root user, exposes port 3000.
- Engine image:
  - Python 3.12 slim with OpenCV/OpenMP libraries.
  - Installs pinned PaddlePaddle and PaddleOCR versions.
  - Bakes PP-OCRv5 mobile models into the image cache under `PADDLE_PDX_CACHE_HOME` so the unprivileged user can access them.
  - Exposes port 8100 and includes a health check with a generous start period due to cold load time.

```mermaid
flowchart TD
Start([Build]) --> BuildApp["Node build stage<br/>npm ci + npm run build"]
BuildApp --> Prune["Prune dev deps"]
Prune --> RuntimeApp["Runtime stage<br/>COPY dist + server.js"]
RuntimeApp --> RunApp["CMD node server.js"]
Start --> BuildEng["Python build stage<br/>pip install requirements"]
BuildEng --> Warmup["Warm PaddleOCR cache"]
Warmup --> RuntimeEng["Runtime stage<br/>USER engine"]
RuntimeEng --> RunEng["CMD uvicorn engine.app:app"]
```

**Diagram sources**
- [Dockerfile:1-43](file://Dockerfile#L1-L43)
- [Dockerfile.engine:1-64](file://Dockerfile.engine#L1-L64)

**Section sources**
- [Dockerfile:1-43](file://Dockerfile#L1-L43)
- [Dockerfile.engine:1-64](file://Dockerfile.engine#L1-L64)

### Docker Compose Orchestration
- Services:
  - `docclassifier`: Node app, depends on engine health, bind-mounts dataset, persists data volume.
  - `docclassifier-engine`: Python engine, bind-mounts dataset, persists models and lexicon volumes.
- Networking:
  - Both services join the external `office-network`.
  - No host ports published; rely on internal routing or an external tunnel.
- Health checks:
  - App probes its own API endpoint.
  - Engine probes `/health` with extended start period.
- Security:
  - Drops all capabilities and disables new privileges.

```mermaid
graph LR
subgraph "Compose Stack"
A["docclassifier"]
E["docclassifier-engine"]
end
V1["docclassifier-data"]
V2["docclassifier-engine-models"]
V3["docclassifier-engine-lexicon"]
D["./dataset"]
N["office-network (external)"]
A --- N
E --- N
A --- D
E --- D
A --- V1
E --- V2
E --- V3
```

**Diagram sources**
- [compose.yaml:1-108](file://compose.yaml#L1-L108)

**Section sources**
- [compose.yaml:1-108](file://compose.yaml#L1-L108)

### Volume Management and Persistence
- `docclassifier-data`: SQLite database and uploaded cover images.
- `docclassifier-engine-models`: Trained classifier artifacts.
- `docclassifier-engine-lexicon`: Re-spacing vocabulary persisted across rebuilds.
- Bind mount `./dataset`: Shared corpus and `corrections.jsonl` between services.

Operational notes:
- Back up these volumes before upgrades or removal.
- Do not bake the corpus into images; it is bind-mounted at runtime.

**Section sources**
- [compose.yaml:26-77](file://compose.yaml#L26-L77)
- [compose.yaml:94-100](file://compose.yaml#L94-L100)
- [Dockerfile.engine:30-38](file://Dockerfile.engine#L30-L38)

### Network Configuration and Security
- Internal-only communication:
  - App calls engine at `http://docclassifier-engine:8100`.
  - Neither service publishes host ports by default.
- External access:
  - Use a Cloudflare tunnel or similar to expose the app securely.
  - If LAN access is required, add explicit port mapping to the app service.
- Hardening:
  - Drop all capabilities and disable privilege escalation.
  - Run as non-root users inside containers.

**Section sources**
- [compose.yaml:24-30](file://compose.yaml#L24-L30)
- [compose.yaml:67-77](file://compose.yaml#L67-L77)
- [compose.yaml:102-108](file://compose.yaml#L102-L108)

### Environment Variables Reference
Application (Node):
- `PORT`: Server port (default 3000).
- `DB_PATH`: Path to SQLite database file.
- `DATASET_DIR`: Directory containing corpus and `corrections.jsonl`.
- `ENGINE_URL`: Base URL of the extraction engine.
- `ENGINE_REQUEST_TIMEOUT_MS`: Per-cover timeout clamped to 1000–600000 ms.
- `ENGINE_MAX_DIMENSION`: Longest side passed to OCR, bounded 640–4000.
- `ENGINE_CONCURRENCY`: Concurrent OCR requests, bounded 1–4.
- `ENGINE_DEVICE`: Device string reported to clients.
- `ENGINE_DET_MODEL`: Detection model name.
- `ENGINE_REC_MODEL`: Recognition model name.
- `OCR_TRAINING_TOKEN`: Required header value for schema/train/lexicon write endpoints.

Engine (Python):
- `ENGINE_DEVICE`: Device string for PaddleOCR.
- `ENGINE_MAX_DIMENSION`: Longest side for preprocessing.
- `ENGINE_CONCURRENCY`: Concurrency setting.
- `ENGINE_DET_MODEL`: Detection model name.
- `ENGINE_REC_MODEL`: Recognition model name.
- `ENGINE_MKLDNN`: Enable oneDNN acceleration where supported.
- `ENGINE_DATASET_DIR`: Corpus directory for training/lexicon operations.
- `ENGINE_LEXICON_PATH`: Path to re-spacing vocabulary file.
- `OCR_TRAINING_TOKEN`: Token validation for training endpoints.

Defaults and behavior are enforced in the application and engine code.

**Section sources**
- [server.ts:17-76](file://server.ts#L17-L76)
- [server.ts:437-451](file://server.ts#L437-L451)
- [engine/paddle_engine.py:126-146](file://engine/paddle_engine.py#L126-L146)
- [engine/api.py:116-126](file://engine/api.py#L116-L126)
- [compose.yaml:11-23](file://compose.yaml#L11-L23)
- [compose.yaml:56-66](file://compose.yaml#L56-L66)

### Performance Tuning Parameters
- Timeout and concurrency:
  - Tune `ENGINE_REQUEST_TIMEOUT_MS` for slow networks or large images.
  - Increase `ENGINE_CONCURRENCY` cautiously; the Paddle session is not thread-safe and defaults to 1.
- Image sizing:
  - Adjust `ENGINE_MAX_DIMENSION` to balance accuracy vs memory/time.
- Model selection:
  - Switch `ENGINE_DET_MODEL` and `ENGINE_REC_MODEL` to heavier variants if needed.
- Acceleration:
  - Set `ENGINE_MKLDNN=1` where oneDNN is healthy to improve CPU throughput.
- Warmup:
  - Call `/api/engine/warmup` during idle periods to preload models.

**Section sources**
- [server.ts:17-42](file://server.ts#L17-L42)
- [engine/paddle_engine.py:169-178](file://engine/paddle_engine.py#L169-L178)
- [engine/api.py:43-56](file://engine/api.py#L43-L56)

### Monitoring Setup
- Health endpoints:
  - Engine `/health` returns status, version, engine info, max dimension, dataset path, and models path.
  - App healthcheck calls its own API endpoint.
- Readiness:
  - Engine healthcheck has a long start period due to model loading.
  - App depends on engine health before starting.
- Observability:
  - Inspect logs from both containers.
  - Monitor volume usage for datasets, models, and lexicon.

**Section sources**
- [engine/api.py:28-40](file://engine/api.py#L28-L40)
- [compose.yaml:38-47](file://compose.yaml#L38-L47)
- [compose.yaml:82-92](file://compose.yaml#L82-L92)
- [Dockerfile.engine:56-63](file://Dockerfile.engine#L56-L63)

### Backup Procedures
- Stop services gracefully or schedule backups during low traffic.
- Back up:
  - `docclassifier-data` (SQLite DB and covers).
  - `docclassifier-engine-models` (trained artifacts).
  - `docclassifier-engine-lexicon` (re-spacing vocabulary).
  - Host bind mount `./dataset` (corpus and `corrections.jsonl`).
- Verify integrity after restore and restart services.

**Section sources**
- [compose.yaml:26-77](file://compose.yaml#L26-L77)
- [compose.yaml:94-100](file://compose.yaml#L94-L100)

### Scaling Considerations
- Horizontal scaling:
  - The app is stateless beyond the mounted data volume; scale behind a reverse proxy.
  - The engine’s Paddle session is not thread-safe; keep `ENGINE_CONCURRENCY` conservative unless you run multiple engine replicas.
- Resource allocation:
  - Allocate sufficient CPU for OCR workloads; consider dedicated nodes for the engine.
  - Ensure adequate disk I/O for SQLite and large images.
- Network topology:
  - Keep engine internal; expose only the app externally.
  - Use the external `office-network` consistently across deployments.

**Section sources**
- [server.ts:36-42](file://server.ts#L36-L42)
- [engine/paddle_engine.py:115-146](file://engine/paddle_engine.py#L115-L146)
- [compose.yaml:1-108](file://compose.yaml#L1-L108)

### Troubleshooting Common Deployment Issues
- Engine cold start delays:
  - The engine takes ~30–45 seconds to load models; use the generous start period and call warmup proactively.
- Unauthorized training endpoints:
  - Ensure `OCR_TRAINING_TOKEN` is set and sent in the `x-training-token` header for schema/train/lexicon writes.
- Timeouts:
  - Validate `ENGINE_REQUEST_TIMEOUT_MS` is within allowed bounds; adjust for workload size.
- Image upload errors:
  - Enforced limits exist on payload size and format; ensure client sends JPEG/PNG/WebP under the limit.
- Network connectivity:
  - Confirm both services are on the same external network and `ENGINE_URL` points to the engine hostname.
- Data persistence:
  - Verify volumes are attached and writable; confirm dataset bind mount exists and is readable.

**Section sources**
- [Dockerfile.engine:56-63](file://Dockerfile.engine#L56-L63)
- [server.ts:24-32](file://server.ts#L24-L32)
- [server.ts:437-451](file://server.ts#L437-L451)
- [engine/api.py:59-91](file://engine/api.py#L59-L91)
- [compose.yaml:38-47](file://compose.yaml#L38-L47)
- [compose.yaml:82-92](file://compose.yaml#L82-L92)

## Dependency Analysis
- Build-time dependencies:
  - Node toolchain for native module compilation.
  - Python packages for PaddleOCR and FastAPI.
- Runtime dependencies:
  - Node app depends on Express, SQLite, and environment configuration.
  - Engine depends on PaddleOCR, NumPy, scikit-learn, and Pillow.
- Service coupling:
  - App depends on engine availability; healthchecks enforce ordering.
  - Both services share the dataset directory for correction feedback loops.

```mermaid
graph TB
PKG["package.json<br/>Node deps"]
REQ["engine/requirements.txt<br/>Python deps"]
APP["server.ts<br/>Express app"]
ENGAPI["engine/api.py<br/>FastAPI router"]
ENGPE["engine/paddle_engine.py<br/>Paddle adapter"]
PKG --> APP
REQ --> ENGAPI
ENGAPI --> ENGPE
APP --> ENGAPI
```

**Diagram sources**
- [package.json:1-44](file://package.json#L1-L44)
- [engine/requirements.txt:1-29](file://engine/requirements.txt#L1-L29)
- [server.ts:1-12](file://server.ts#L1-L12)
- [engine/api.py:1-22](file://engine/api.py#L1-L22)
- [engine/paddle_engine.py:1-14](file://engine/paddle_engine.py#L1-L14)

**Section sources**
- [package.json:1-44](file://package.json#L1-L44)
- [engine/requirements.txt:1-29](file://engine/requirements.txt#L1-L29)

## Performance Considerations
- Prefer warmup before peak scanning sessions.
- Tune `ENGINE_MAX_DIMENSION` based on typical cover resolution.
- Use `ENGINE_CONCURRENCY=1` unless you have multiple engine instances.
- Consider enabling `ENGINE_MKLDNN=1` on Linux where oneDNN is stable.
- Monitor disk I/O for SQLite and large cover images.
- Keep model weights cached in the image to avoid first-run downloads.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
- Health check failures:
  - Check engine logs for import or initialization errors.
  - Verify start period and interval settings.
- Training disabled:
  - Ensure `OCR_TRAINING_TOKEN` is configured and headers match.
- Slow responses:
  - Review timeouts and concurrency settings.
  - Validate image sizes and formats.
- Missing data:
  - Confirm volumes are mounted and dataset bind mount is present.
  - Check permissions for non-root users.

**Section sources**
- [compose.yaml:38-47](file://compose.yaml#L38-L47)
- [compose.yaml:82-92](file://compose.yaml#L82-L92)
- [server.ts:437-451](file://server.ts#L437-L451)
- [engine/api.py:28-40](file://engine/api.py#L28-L40)

## Conclusion
This deployment uses a minimal, secure, and portable stack: a Node app serving the UI/API and a Python engine performing OCR on CPU. Docker Compose orchestrates services, enforces health checks, and manages persistent volumes. With careful environment configuration, performance tuning, and disciplined backup practices, the system scales predictably in production while keeping sensitive components internal and protected.

[No sources needed since this section summarizes without analyzing specific files]

## Appendices

### Quick Start Checklist
- Create the external network if not present.
- Build images and start services.
- Verify health endpoints.
- Configure `OCR_TRAINING_TOKEN` before enabling training features.
- Perform a warmup call to preload models.
- Back up volumes regularly.

**Section sources**
- [README.md:96-137](file://README.md#L96-L137)
- [compose.yaml:1-108](file://compose.yaml#L1-L108)