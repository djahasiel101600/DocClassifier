---
kind: build_system
name: Docker Compose Multi-Stage Build for Node + FastAPI Engine
category: build_system
scope:
    - '**'
source_files:
    - Dockerfile
    - Dockerfile.engine
    - compose.yaml
    - package.json
    - vite.config.ts
    - engine/requirements.txt
---

## Build System Overview

The DocClassifier monorepo has no Makefile, CI pipeline, or release script. Build and packaging are expressed entirely through Dockerfiles plus npm/Vite scripts orchestrated by a single `compose.yaml`.

### Toolchain

- **Node/Express server**: built with TypeScript (`tsc --build`) then bundled into a single ESM `server.js` via esbuild, with native dependencies (`better-sqlite3`, `express`, `dotenv`, `vite`) marked `--external`. The Vite frontend is compiled separately to `dist/`.
- **Frontend**: Vite 8 + React + Tailwind CSS (via `@tailwindcss/vite`). A custom `closeBundle` hook copies `src/assets` into `dist/src/assets` so root-relative asset URLs resolve in production.
- **OCR engine**: Python 3.12 + PaddlePaddle CPU wheel + PaddleOCR 3.x (PP-OCRv5) + FastAPI/Uvicorn, pinned in `engine/requirements.txt`.
- **Container orchestration**: `compose.yaml` defines two services — `docclassifier` (Node) and `docclassifier-engine` (Python) — on an external network named `office-network`.

### Key Files

| File | Role |
|---|---|
| `Dockerfile` | Multi-stage build for the Node app: `node:22-bookworm-slim` build stage installs `python3 make g++` (needed for `better-sqlite3`'s `node-gyp rebuild`), runs `npm ci` + `npm run build`, then prunes dev deps; runtime stage copies only `package.json`, `node_modules`, `server.js`, `dist/`, and creates `/app/data/covers` under `USER node`. |
| `Dockerfile.engine` | Multi-stage-free Python image: installs OpenCV/GL shared libs (`libgl1`, `libglib2.0-0`, `libgomp1`), installs `engine/requirements.txt`, copies `engine/`, bakes PP-OCRv5 model weights into the image via a warm-up `python -c` invocation that asserts the cache directory exists, then switches to a non-root `engine` user. Exposes port 8100 with a generous `HEALTHCHECK` (`start-period=90s`). |
| `compose.yaml` | Declares both services, environment variables (all overridable via `${VAR:-default}`), volumes (`docclassifier-data`, `docclassifier-engine-models`, `docclassifier-engine-lexicon`), healthchecks, `depends_on` with `condition: service_healthy`, and `security_opt: no-new-privileges:true` + `cap_drop: ALL`. |
| `package.json` | Defines `build`, `dev`, `migrate`, `start`, `test`, `preview`, `clean`, `lint` scripts. `build` chains `tsc --build && esbuild ... && vite build`; `test` runs `node --test tests/integration/*.test.js`. |
| `vite.config.ts` | Registers React + Tailwind plugins and the asset-copy plugin; exposes `DISABLE_HMR` env var to toggle HMR/watch for constrained environments. |
| `engine/requirements.txt` | Pins `paddlepaddle>=3.3,<4`, `paddleocr>=3.3,<3.4`, `fastapi>=0.115,<1`, `uvicorn[standard]>=0.30,<1`, `pydantic>=2,<3`, `pillow>=10`, `numpy>=2`, `scikit-learn>=1.5,<2`. Comments document why OpenCV is intentionally omitted (conflict with Paddle's bundled opencv-contrib-python). |

### Architecture & Conventions

- **Two images, one compose file**: `docclassifier:latest` (Node) depends on `docclassifier-engine:latest` (Python); the app sets `ENGINE_URL=http://docclassifier-engine:8100` and calls OCR endpoints over HTTP.
- **Baked-in ML artifacts**: Model weights are downloaded once during `docker build` of `Dockerfile.engine` and asserted present before the image is committed. This avoids first-run downloads inside air-gapped environments ("a records-room box has no route to the internet").
- **Persistent data via named volumes**: SQLite DB (`docclassifier-data`), trained classifier models (`docclassifier-engine-models`), and lexicon (`docclassifier-engine-lexicon`) survive container rebuilds. The dataset itself is bind-mounted from `./dataset`.
- **Non-root runtime**: Both containers switch to unprivileged users (`node` in `Dockerfile`, `engine` in `Dockerfile.engine`).
- **Environment-driven configuration**: All tunables (`ENGINE_DEVICE`, `ENGINE_MAX_DIMENSION`, `ENGINE_CONCURRENCY`, `ENGINE_DET_MODEL`, `ENGINE_REC_MODEL`, `ENGINE_MKLDNN`, `ENGINE_REQUEST_TIMEOUT_MS`, `DOCKER_NETWORK`) are exposed as `${VAR:-default}` overrides in `compose.yaml`.
- **Health-first startup ordering**: `docclassifier` `depends_on` uses `condition: service_healthy`; the engine's `HEALTHCHECK` polls `/health` with a 90s start period because Paddle import takes ~30–45s.

### Conventions & Constraints Observed

- Dependencies are installed with `npm ci` (lockfile-enforced) in the Docker build stage; dev dependencies are removed with `npm prune --omit=dev` before the runtime stage.
- Native Node addons require a build toolchain inside the image: `python3 make g++` are installed explicitly because `better-sqlite3` triggers `node-gyp rebuild`.
- The engine image pins PaddleOCR to the 3.3 line deliberately; comments note that unpinned installs resolve paddleocr 3.8 / paddlex 3.8 which is not exercised here.
- OpenCV is not listed in `engine/requirements.txt`; comments explain that adding `opencv-python-headless` alongside Paddle's bundled `opencv-contrib-python` crashes the interpreter with an access violation rather than a Python exception.
- The `engine/models` and `engine-lexicon` directories are mounted as named volumes so trained artifacts outlive the container; comments state "a rebuilt lexicon that dies with a redeploy is no lexicon."
- The corpus (`dataset/`) is bind-mounted at runtime and never baked into the engine image; comments note "a binder transcript should not end up in a distributed image."
- Container security posture: both services set `security_opt: no-new-privileges:true` and `cap_drop: ALL`.
- No CI/CD, Makefile, or automated release process was found in the repository; builds are driven manually via `docker compose build` / `npm run build`.