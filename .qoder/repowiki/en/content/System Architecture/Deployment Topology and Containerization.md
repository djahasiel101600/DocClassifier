# Deployment Topology and Containerization

<cite>
**Referenced Files in This Document**
- [Dockerfile](file://Dockerfile)
- [Dockerfile.engine](file://Dockerfile.engine)
- [compose.yaml](file://compose.yaml)
- [.dockerignore](file://.dockerignore)
- [server.ts](file://server.ts)
- [engine/app.py](file://engine/app.py)
- [engine/api.py](file://engine/api.py)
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

## Introduction
This document describes the deployment topology and containerization strategy for DocClassifier. It explains how the main application and OCR engine are packaged as Docker images, orchestrated with Docker Compose, and configured for production. It covers service dependencies, networking, volumes, environment variables, scaling considerations, health checks, logging aggregation, and monitoring patterns.

## Project Structure
The project ships two containers:
- Main application (Node/Express): serves the UI, manages SQLite data, and proxies OCR requests to the engine.
- OCR engine (Python/FastAPI + PaddleOCR): performs text detection/recognition and optional training/lexicon operations.

```mermaid
graph TB
subgraph "Compose Network"
A["docclassifier<br/>Node Express :3000"]
B["docclassifier-engine<br/>FastAPI :8100"]
end
V1["Volume: docclassifier-data"]
V2["Volume: docclassifier-engine-models"]
V3["Volume: docclassifier-engine-lexicon"]
M["Bind mount: ./dataset"]
A --> |"HTTP /api/engine/*"| B
A --> |"SQLite DB & Covers"| V1
B --> |"Trained artifacts"| V2
B --> |"Lexicon JSON"| V3
A --> |"Read/write corrections"| M
B --> |"Read corpus"| M
```

**Diagram sources**
- [compose.yaml:4-92](file://compose.yaml#L4-L92)
- [Dockerfile:20-43](file://Dockerfile#L20-L43)
- [Dockerfile.engine:1-64](file://Dockerfile.engine#L1-L64)

**Section sources**
- [compose.yaml:1-108](file://compose.yaml#L1-L108)
- [Dockerfile:1-43](file://Dockerfile#L1-L43)
- [Dockerfile.engine:1-64](file://Dockerfile.engine#L1-L64)

## Core Components
- Node application image: multi-stage build, runs a bundled server on port 3000, persists SQLite and cover images under a volume.
- Python engine image: installs PaddleOCR and dependencies, warms model cache at build time, exposes FastAPI endpoints on port 8100.
- Compose orchestration: defines services, networks, volumes, environment variables, depends_on with health conditions, and security hardening.

Key runtime behaviors:
- The app reads configuration from environment variables and calls the engine over HTTP.
- The engine exposes health, warmup, process, train, and lexicon endpoints.
- Dataset is bind-mounted so both services share the same corpus and corrections file.

**Section sources**
- [Dockerfile:1-43](file://Dockerfile#L1-L43)
- [Dockerfile.engine:1-64](file://Dockerfile.engine#L1-L64)
- [compose.yaml:4-92](file://compose.yaml#L4-L92)
- [engine/app.py:1-27](file://engine/app.py#L1-L27)
- [engine/api.py:1-126](file://engine/api.py#L1-L126)
- [server.ts:17-42](file://server.ts#L17-L42)

## Architecture Overview
The system uses a two-service architecture connected via an internal Docker network. The Node app is the public-facing service; the OCR engine is internal-only. Data persistence is split between a named volume for the app’s database and covers, and named volumes for engine artifacts. The dataset folder is bind-mounted into both services.

```mermaid
sequenceDiagram
participant Client as "Browser"
participant App as "docclassifier ( : 3000)"
participant Engine as "docclassifier-engine ( : 8100)"
participant FS as "Volumes & Bind Mounts"
Client->>App : POST /api/engine/process
App->>Engine : POST /process (image bytes)
Engine-->>App : { fields, confidence, evidence }
App->>FS : Persist binder metadata and cover image
App-->>Client : JSON result
Note over App,Engine : Health checks ensure Engine is ready before App starts serving traffic.
```

**Diagram sources**
- [server.ts:765-800](file://server.ts#L765-L800)
- [engine/api.py:59-91](file://engine/api.py#L59-L91)
- [compose.yaml:31-33](file://compose.yaml#L31-L33)
- [compose.yaml:82-92](file://compose.yaml#L82-L92)

## Detailed Component Analysis

### Docker Images
- Application image
  - Multi-stage build using Node 22 slim. Installs toolchain for native modules, builds assets, prunes dev dependencies, and runs as non-root user. Exposes port 3000.
- Engine image
  - Python 3.12 slim with PaddleOCR CPU wheels. Installs OpenCV shared libraries and OpenMP runtime. Copies requirements and source, creates a dedicated unprivileged user, pre-warms model cache into the image, and exposes port 8100. Includes a HEALTHCHECK that probes /health.

```mermaid
flowchart TD
Start(["Build"]) --> BuildApp["Node build stage<br/>npm ci + npm run build"]
BuildApp --> Prune["npm prune --omit=dev"]
Prune --> RuntimeApp["Runtime stage<br/>COPY dist + node_modules"]
RuntimeApp --> RunApp["CMD node server.js"]
Start --> BuildEngine["Python build stage<br/>pip install requirements"]
BuildEngine --> Warmup["Warm Paddle model cache"]
Warmup --> User["Create 'engine' user"]
User --> RunEngine["CMD uvicorn engine.app:app :8100"]
```

**Diagram sources**
- [Dockerfile:1-43](file://Dockerfile#L1-L43)
- [Dockerfile.engine:1-64](file://Dockerfile.engine#L1-L64)

**Section sources**
- [Dockerfile:1-43](file://Dockerfile#L1-L43)
- [Dockerfile.engine:1-64](file://Dockerfile.engine#L1-L64)

### Service Orchestration and Networking
- Services
  - docclassifier: Node app, depends on engine being healthy, exposes 3000 internally, mounts data volume and dataset bind mount.
  - docclassifier-engine: Python FastAPI service, exposes 8100 internally, mounts dataset bind mount plus two named volumes for models and lexicon.
- Networking
  - Both services join an external network named office-network by default. The app reaches the engine via service name and port.
- Security
  - Both services drop all capabilities and disable privilege escalation.

```mermaid
graph LR
Net["External network: office-network"]
App["docclassifier :3000"]
Eng["docclassifier-engine :8100"]
VolData["volume: docclassifier-data"]
VolModels["volume: docclassifier-engine-models"]
VolLex["volume: docclassifier-engine-lexicon"]
Bind["bind mount: ./dataset"]
Net --> App
Net --> Eng
App --> |"HTTP"| Eng
App --> VolData
App --> Bind
Eng --> VolModels
Eng --> VolLex
Eng --> Bind
```

**Diagram sources**
- [compose.yaml:4-92](file://compose.yaml#L4-L92)
- [compose.yaml:94-108](file://compose.yaml#L94-L108)

**Section sources**
- [compose.yaml:4-92](file://compose.yaml#L4-L92)
- [compose.yaml:94-108](file://compose.yaml#L94-L108)

### Volume Management
- docclassifier-data: holds SQLite database and uploaded cover images.
- docclassifier-engine-models: stores trained classifier artifacts.
- docclassifier-engine-lexicon: stores re-spacing vocabulary.
- ./dataset: bind-mounted into both services; the app writes corrections.jsonl, the engine reads it.

Best practices:
- Back up named volumes before upgrades or removal.
- Keep dataset bind mount read-only where possible to avoid accidental edits.
- Ensure correct ownership and permissions for the engine user when mounting host directories.

**Section sources**
- [compose.yaml:26-28](file://compose.yaml#L26-L28)
- [compose.yaml:69-75](file://compose.yaml#L69-L75)
- [compose.yaml:94-100](file://compose.yaml#L94-L100)

### Environment Variables and Configuration
Application (Node)
- PORT, DB_PATH, DATASET_DIR, ENGINE_URL, ENGINE_REQUEST_TIMEOUT_MS, ENGINE_MAX_DIMENSION, ENGINE_CONCURRENCY, ENGINE_DEVICE, ENGINE_DET_MODEL, ENGINE_REC_MODEL, OCR_TRAINING_TOKEN.

Engine (Python)
- ENGINE_DEVICE, ENGINE_MAX_DIMENSION, ENGINE_CONCURRENCY, ENGINE_DET_MODEL, ENGINE_REC_MODEL, ENGINE_MKLDNN, ENGINE_DATASET_DIR, ENGINE_LEXICON_PATH, OCR_TRAINING_TOKEN.

Defaults and constraints:
- Timeouts are clamped to safe ranges. Concurrency defaults to 1 because the Paddle session is not thread-safe.
- OCR training endpoints require a token header; without it, write endpoints return unauthorized.

```mermaid
flowchart TD
Env(["Environment"]) --> AppCfg["server.ts reads config"]
Env --> EngCfg["engine/api.py reads config"]
AppCfg --> Timeout["ENGINE_REQUEST_TIMEOUT_MS<br/>clamped 1000-600000"]
AppCfg --> Dim["ENGINE_MAX_DIMENSION<br/>bounded 640-4000"]
AppCfg --> Conc["ENGINE_CONCURRENCY<br/>bounded 1-4"]
AppCfg --> Device["ENGINE_DEVICE"]
AppCfg --> Models["ENGINE_DET_MODEL / ENGINE_REC_MODEL"]
EngCfg --> Same["Same set of ENGINE_* vars"]
```

**Diagram sources**
- [server.ts:17-42](file://server.ts#L17-L42)
- [compose.yaml:11-23](file://compose.yaml#L11-L23)
- [compose.yaml:56-66](file://compose.yaml#L56-L66)

**Section sources**
- [server.ts:17-42](file://server.ts#L17-L42)
- [compose.yaml:11-23](file://compose.yaml#L11-L23)
- [compose.yaml:56-66](file://compose.yaml#L56-L66)

### Health Checks and Startup Ordering
- Engine health check
  - Probes http://127.0.0.1:8100/health with generous start period due to model load time.
- App health check
  - Probes http://127.0.0.1:3000/api/reports to confirm the API is responsive.
- Dependency ordering
  - The app depends_on engine with condition service_healthy, ensuring the engine is ready before the app begins serving traffic.

```mermaid
stateDiagram-v2
[*] --> Starting
Starting --> EngineHealthy : "Engine /health ok"
EngineHealthy --> AppHealthy : "App /api/reports ok"
AppHealthy --> Running : "Ready"
Running --> Failed : "Healthcheck fails"
Failed --> Running : "Restarted and healthy"
```

**Diagram sources**
- [compose.yaml:31-33](file://compose.yaml#L31-L33)
- [compose.yaml:38-47](file://compose.yaml#L38-L47)
- [compose.yaml:82-92](file://compose.yaml#L82-L92)
- [Dockerfile.engine:58-61](file://Dockerfile.engine#L58-L61)

**Section sources**
- [compose.yaml:31-33](file://compose.yaml#L31-L33)
- [compose.yaml:38-47](file://compose.yaml#L38-L47)
- [compose.yaml:82-92](file://compose.yaml#L82-L92)
- [Dockerfile.engine:58-61](file://Dockerfile.engine#L58-L61)

### Logging Aggregation and Monitoring
- Container logs
  - Use docker compose logs to stream stdout/stderr from both services.
  - For structured logs, configure each service to emit JSON and forward to a log shipper (e.g., Fluent Bit, Vector).
- Health and readiness
  - Rely on compose healthchecks for liveness/readiness signals. Integrate with orchestrators (Docker Swarm, Kubernetes) using these signals.
- Metrics
  - Add lightweight metrics endpoints if needed (e.g., Prometheus client) and scrape via a sidecar or central agent.
- Observability tips
  - Correlate request IDs across app and engine calls.
  - Track engine warmup duration and per-request latency.
  - Monitor volume usage for datasets and artifacts.

[No sources needed since this section provides general guidance]

### Scaling Considerations
- Horizontal scaling
  - The Node app can be scaled horizontally behind a reverse proxy/load balancer.
  - The OCR engine should be scaled carefully: concurrency is bounded and sessions are not thread-safe. Prefer multiple engine replicas behind a load balancer rather than increasing concurrency beyond configured limits.
- Resource sizing
  - The engine image includes heavy ML dependencies; allocate sufficient CPU and memory.
  - Tune ENGINE_MAX_DIMENSION and ENGINE_CONCURRENCY based on available resources and throughput targets.
- Statelessness
  - The app is stateless except for SQLite and cover images; use persistent volumes for durability.
  - The engine is stateless regarding inference; keep models and lexicon on persistent volumes.

[No sources needed since this section provides general guidance]

### Production Deployment Patterns
- External exposure
  - Do not publish ports directly; route through a secure tunnel or ingress. The README notes pointing a Cloudflare tunnel at the app hostname.
- Secrets management
  - Store OCR_TRAINING_TOKEN and other secrets in a secrets manager or encrypted .env files injected at runtime.
- Image hygiene
  - Use .dockerignore to exclude unnecessary files and reduce image size.
- Backup strategy
  - Regularly back up named volumes (database, models, lexicon) and any bind-mounted datasets.

**Section sources**
- [.dockerignore:1-24](file://.dockerignore#L1-L24)
- [README.md:110-129](file://README.md#L110-L129)

## Dependency Analysis
Service-level dependencies:
- docclassifier depends on docclassifier-engine (service_healthy).
- Both depend on shared network and volumes.

```mermaid
graph TD
App["docclassifier"] --> |depends_on (healthy)| Engine["docclassifier-engine"]
App --> |reads/writes| DataVol["docclassifier-data"]
App --> |bind mount| Dataset["./dataset"]
Engine --> |writes| ModelsVol["docclassifier-engine-models"]
Engine --> |writes| LexVol["docclassifier-engine-lexicon"]
Engine --> |reads| Dataset
```

**Diagram sources**
- [compose.yaml:31-33](file://compose.yaml#L31-L33)
- [compose.yaml:26-28](file://compose.yaml#L26-L28)
- [compose.yaml:69-75](file://compose.yaml#L69-L75)
- [compose.yaml:94-100](file://compose.yaml#L94-L100)

**Section sources**
- [compose.yaml:4-92](file://compose.yaml#L4-L92)

## Performance Considerations
- Model warmup
  - The engine pre-warms model caches at build time to avoid first-run downloads and cold-start penalties.
- Concurrency
  - Default concurrency is 1; increase only if you have adequate CPU and validated thread-safety.
- Image size
  - Engine image is large due to ML dependencies; consider caching layers and minimizing base image footprint.
- I/O
  - Avoid excessive disk I/O on dataset during peak processing; consider SSD-backed volumes for high-throughput environments.

**Section sources**
- [Dockerfile.engine:39-50](file://Dockerfile.engine#L39-L50)
- [server.ts:36-42](file://server.ts#L36-L42)

## Troubleshooting Guide
Common issues and resolutions:
- Engine not reachable
  - Verify ENGINE_URL and network connectivity. Check engine logs and health endpoint.
- Training endpoints unauthorized
  - Ensure OCR_TRAINING_TOKEN is set and passed in the x-training-token header.
- Slow startup
  - Confirm start_period is sufficient for model loading; monitor engine health logs.
- Permission errors on volumes
  - Ensure correct ownership for engine user and dataset directory.
- Large uploads rejected
  - Respect max upload sizes enforced by app and engine.

Operational checks:
- docker compose ps to verify status.
- docker compose logs <service> to inspect output.
- curl the health endpoints inside containers to validate readiness.

**Section sources**
- [server.ts:437-451](file://server.ts#L437-L451)
- [engine/api.py:28-40](file://engine/api.py#L28-L40)
- [compose.yaml:38-47](file://compose.yaml#L38-L47)
- [compose.yaml:82-92](file://compose.yaml#L82-L92)

## Conclusion
DocClassifier’s deployment uses a clear separation of concerns: a Node-based application for UI and data management, and a Python-based OCR engine for text extraction. Docker Compose orchestrates the services with explicit health checks, secure networking, and persistent volumes. Environment variables control behavior and performance characteristics. With careful attention to scaling, logging, and backups, this setup supports reliable production deployments.