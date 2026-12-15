---
kind: logging_system
name: No structured logging system — bare console/uvicorn output only
category: logging_system
scope:
    - '**'
source_files:
    - server.ts
    - migrate.ts
    - engine/app.py
    - engine/requirements.txt
    - Dockerfile.engine
---

## What system/approach is used

The repository does **not** implement a logging subsystem. There is no dedicated logger framework, no log-level configuration, and no structured-log formatter anywhere in the codebase.

- Node/Express API (`server.ts`, `migrate.ts`): logs are produced with plain `console.log` / `console.error`. No `winston`, `pino`, `morgan`, or similar package is imported.
- FastAPI OCR engine (`engine/app.py`, `engine/api.py`, `engine/paddle_engine.py`, etc.): no Python `logging` import exists; all output goes through whatever `uvicorn` (the ASGI server) emits by default.
- Frontend React SPA (`src/`): no logging calls at all.

## Key files and packages

- `server.ts` — the only place in the Node side that writes to stdout/stderr:
  - Line 1400: `console.error('Failed to check batch duplicates:', err);`
  - Line 2412: `console.log('DocClassifier listening on http://localhost:${PORT} (engine: ${ENGINE_URL})');`
- `migrate.ts` — line 44: `console.log('DocClassifier database migrated: ${dbPath}');`
- `engine/app.py` — FastAPI entry point; no logging setup. The docstring documents running it via `uvicorn engine.app:app --host 127.0.0.1 --port 8100`, so uvicorn's default stderr handler is the effective sink for engine output.
- `Dockerfile.engine` — sets `PYTHONUNBUFFERED=1` so Python `print()`/stderr is flushed immediately, but does not configure any logger.
- `engine/requirements.txt` — lists `fastapi`, `uvicorn[standard]`, `python-dotenv`, `pydantic`, `paddleocr`, `scikit-learn`; no logging library dependency.
- `package.json` — no logging-related npm dependencies.

## Architecture and conventions

- Logging is ad-hoc and process-local. Each component prints directly to its process's standard streams; there is no central logger object, no log rotation, and no correlation ID propagation between the Express API and the PaddleOCR engine.
- Error paths use `console.error` (e.g. duplicate-check failure in `server.ts`), while startup/lifecycle messages use `console.log`.
- Because the engine runs as a separate container behind HTTP, cross-process tracing relies on request/response payloads rather than shared log streams.

## Conventions and constraints

Observed conventions (descriptive):
- Node-side diagnostics go through `console.log` / `console.error` from `server.ts` and `migrate.ts`.
- Engine-side diagnostics come from uvicorn's default stderr output; nothing in `engine/` configures Python's `logging` module.
- Dockerized engine uses `PYTHONUNBUFFERED=1` so output is unbuffered.

Enforced rules (from authoritative sources):
- `Dockerfile.engine` enforces `PYTHONUNBUFFERED=1` (line 10) and launches the engine with `CMD ["uvicorn", "engine.app:app", "--host", "0.0.0.0", "--port", "8100"]` (line 63), which means uvicorn's built-in access/error logging is the only structured-ish output available for the engine.
- `engine/app.py` docstring states the service is run via `uvicorn engine.app:app --host 127.0.0.1 --port 8100`, confirming uvicorn is the sole runtime boundary for engine output.

Because there is no logging framework, log levels, structured fields, or sinks beyond the language defaults, this category has very limited applicability here.