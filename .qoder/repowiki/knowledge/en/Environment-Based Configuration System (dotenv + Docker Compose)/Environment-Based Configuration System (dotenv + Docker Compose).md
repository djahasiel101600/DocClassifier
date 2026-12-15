---
kind: configuration_system
name: Environment-Based Configuration System (dotenv + Docker Compose)
category: configuration_system
scope:
    - '**'
source_files:
    - .env.example
    - compose.yaml
    - server.ts
    - engine/app.py
    - Dockerfile
    - Dockerfile.engine
    - package.json
---

## What system/approach is used

The repository uses a plain **environment-variable** configuration strategy with no dedicated config library. Both the Node/Express API (`server.ts`) and the Python FastAPI engine (`engine/app.py`) load `.env` files via `dotenv` at process start, then read values from `process.env`. Runtime overrides are supplied through **Docker Compose** `environment:` blocks and per-container `ENV` directives in `Dockerfile` / `Dockerfile.engine`. There is no YAML/TOML/JSON config file consumed by the application at runtime; all tunables are environment variables.

## Key files and packages

- `.env.example` — authoritative inventory of every supported variable, with defaults and documented ranges.
- `compose.yaml` — production deployment surface: maps env vars into both `docclassifier` and `docclassifier-engine` services, sets default values via `${VAR:-default}` syntax, and mounts shared volumes for dataset/models/lexicon.
- `server.ts` — Node entry point that imports `dotenv/config`, reads `PORT`, `DB_PATH`, `DATASET_DIR`, `ENGINE_*`, and `OCR_TRAINING_TOKEN`, validates them, and exposes `/api/engine/config` so the frontend can discover current settings.
- `engine/app.py` — Python entry point that calls `load_dotenv()` before importing routers, so `ENGINE_*` variables are present when the Paddle session singleton is constructed.
- `Dockerfile` — sets `NODE_ENV=production`, `PORT=3000`, `DB_PATH=/app/data/docclassifier.db` as image-level defaults.
- `Dockerfile.engine` — sets `ENGINE_DEVICE`, `ENGINE_MAX_DIMENSION`, `ENGINE_CONCURRENCY`, `PADDLE_PDX_CACHE_HOME` as image-level defaults and pins model names baked into the image.
- `package.json` — declares `dotenv` as a dependency and wires `dev`/`start` scripts to run `server.js`.

## Architecture and conventions

1. **Two processes, one env contract.** The Node server and the Python engine share a common set of `ENGINE_*` variables (`ENGINE_URL`, `ENGINE_REQUEST_TIMEOUT_MS`, `ENGINE_MAX_DIMENSION`, `ENGINE_CONCURRENCY`, `ENGINE_DEVICE`, `ENGINE_DET_MODEL`, `ENGINE_REC_MODEL`). The server passes `ENGINE_URL` to reach the engine; the engine reads device/model/concurrency/dimension directly. `compose.yaml` mirrors these into both service blocks so they stay in sync.

2. **Validation at startup, not at request time.** `server.ts` parses and bounds numeric config on import:
   - `ENGINE_REQUEST_TIMEOUT_MS` must be a safe integer between 1000 and 600000 or the process throws immediately.
   - `readBoundedInt` clamps `ENGINE_MAX_DIMENSION` to `[640, 4000]` (fallback 1600) and `ENGINE_CONCURRENCY` to `[1, 4]` (fallback 1).
   - `ENGINE_URL` is trimmed and trailing slashes are stripped.
   - `ENGINE_DEVICE` is lower-cased; `ENGINE_DET_MODEL` / `ENGINE_REC_MODEL` are trimmed.

3. **Secrets gated behind a token header.** `OCR_TRAINING_TOKEN` is required to enable any write path that mutates schemas, triggers training, or rebuilds the lexicon. `authorizeOcrTraining` returns HTTP 503 if the var is unset and HTTP 403 if the `x-training-token` header does not match via `crypto.timingSafeEqual`. This is the only secret mechanism in the repo.

4. **Defaults everywhere, overrides only where needed.** Every variable has a documented default in `.env.example`; `compose.yaml` supplies the same defaults using `${VAR:-default}` so an empty `.env` still boots. `Dockerfile` and `Dockerfile.engine` repeat the most critical ones as `ENV` so containers are runnable without compose.

5. **Config is self-documenting to the UI.** `/api/engine/config` returns `{ engine, device, maxDimension, models, concurrency, timeoutMs }` so the React frontend renders the effective configuration without re-parsing env.

6. **Engine-side env loading order matters.** `engine/app.py` explicitly comments that `load_dotenv()` runs *before* importing `engine.api`, because the engine singleton (and its Paddle sessions) is built during router import and needs `ENGINE_*` already populated.

7. **Path configuration is resolved relative to the running binary.** `server.ts` resolves `DATA_DIR` from `__dirname`, then derives `COVERS_DIR` and `DATASET_DIR`; `DB_PATH` is overridden by env but otherwise lands under `data/`. The engine side receives `ENGINE_DATASET_DIR` and `ENGINE_LEXICON_PATH` via compose env and stores artifacts under `/app/engine/models` and `/app/engine-lexicon` (persisted as named volumes).

## Conventions and constraints

- All runtime tunables are declared as uppercase environment variables; there is no config object passed around the codebase — consumers read `process.env` directly.
- Numeric configuration is validated with explicit min/max bounds at startup; out-of-range values cause the process to fail fast rather than misbehave later.
- `ENGINE_URL` defaults to `http://127.0.0.1:8100` for local development; `compose.yaml` overrides it to `http://docclassifier-engine:8100` for containerized deployments. The comment in `.env.example` states that port 8100 must never be published to the host.
- `ENGINE_CONCURRENCY` defaults to `1` because the Paddle OCR session is not thread-safe; widening it requires explicit opt-in.
- `ENGINE_MKLDNN` defaults to `0` due to a known crash on the Windows CPU build; enabling it is an explicit override with documented risk.
- `OCR_TRAINING_TOKEN` is mandatory for schema/train/lexicon mutation endpoints; without it those endpoints return 503. It is described in `.env.example` as "Generate a random secret; keep it server-side."
- Dataset paths are shared across processes: the Node server writes `corrections.jsonl` into `DATASET_DIR`, and the engine reads the same directory when refining — this is a deliberate cross-process convention, not a separate config channel.
- `DOCKER_NETWORK` is a compose-only variable (documented in `.env.example`) that lets deployments join an externally-named network without editing `compose.yaml`.
- Image-level defaults in `Dockerfile` / `Dockerfile.engine` act as fallbacks; `compose.yaml` is the single source of truth for deployment-specific values.