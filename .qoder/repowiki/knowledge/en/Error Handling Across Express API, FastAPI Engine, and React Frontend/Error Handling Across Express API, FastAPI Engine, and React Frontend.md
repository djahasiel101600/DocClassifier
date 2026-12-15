---
kind: error_handling
name: Error Handling Across Express API, FastAPI Engine, and React Frontend
category: error_handling
scope:
    - '**'
source_files:
    - engine/paddle_engine.py
    - engine/api.py
    - engine/pipeline.py
    - engine/classify.py
    - server.ts
    - src/lib/api.ts
    - src/lib/imageUtils.ts
    - src/lib/stagedQueueStorage.ts
---

## Overview

The DocClassifier monorepo composes three layers — a Node/Express API (`server.ts`), a Python FastAPI OCR engine (`engine/api.py` + `engine/paddle_engine.py`), and a React/Vite frontend (`src/lib/api.ts`) — each with its own error-handling style. There is no shared error type or middleware; errors are handled per-layer.

## Python FastAPI Engine

**Custom exception hierarchy.** `engine/paddle_engine.py` defines:
- `EngineError(RuntimeError)` — base for "the engine could not be loaded or could not complete a read" (line 33).
- `EngineContractError(EngineError)` — subclass raised when PaddleOCR returns an unexpected result shape (line 47).

These are the only domain-specific exceptions in the engine. All other failures surface as standard-library exceptions (`ValueError`, `OSError`, `json.JSONDecodeError`).

**HTTP boundary mapping.** `engine/api.py` is the single place where Python exceptions become HTTP responses. Every endpoint wraps its body in `try/except` blocks that map:
- `EngineError` → `HTTPException(status_code=503, detail=str(exc)) from exc` (lines 50–51, 89–90) — used for warmup and process calls.
- `ValueError` → `HTTPException(status_code=422, detail=str(exc)) from exc` (lines 87–88, 100–101).
- `OSError` → `HTTPException(status_code=500, ...)` for lexicon write failures (lines 112–113).
- `json.JSONDecodeError` → `HTTPException(status_code=422, ...)` (lines 80–81).

Input validation errors are raised directly as `HTTPException` with explicit status codes: `415` (wrong image format), `400` (empty upload), `413` (size / payload too large), `422` (invalid schemas). The `from exc` chaining preserves the original traceback while returning a clean JSON `detail` field.

**Defensive fallbacks.** In `engine/classify.py` line 174, a bare `except Exception:` catches stale artifacts so a bad model file does not break a scan. In `engine/pipeline.py` line 75, `EngineError` is caught to degrade gracefully. In `engine/paddle_engine.py` `_load()`, import and init failures are wrapped in `EngineError` with `from exc` (lines 156–158, 180–183), so a missing PaddleOCR install surfaces as a 503 rather than a crash.

## Node/Express API (`server.ts`)

**No global error handler.** There is no `app.use((err, req, res, next) => ...)` middleware. Instead, each route handler uses inline `try/catch` blocks and writes `res.status(...).json({ error: ... })` directly.

**Validation errors throw `Error`.** Input validation helpers raise plain `new Error('...')` messages (e.g., lines 165, 170, 175, 338, 340, 343, 346, 355, 358, 361, 364, 373, 379, 382, 385, 390, 393, 396, 399, 402, 405). These are caught by surrounding `try/catch` blocks that translate them into `400` responses via `res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid OCR schema.' })` (lines 631–632, 676–677).

**Engine proxying.** When calling the FastAPI engine, the server maps upstream status codes: `engineResponse.ok ? 200 : 502` (line 544), and non-JSON responses get `502` with a `detail` slice of the raw body (lines 538–541, 697, 738). Network/timeouts produce `502` (line 546) or `504` (line 716) depending on whether the failure was a timeout. Training endpoints use `authorizeOcrTraining()` which returns `503` when `OCR_TRAINING_TOKEN` is unset and `403` for a bad token (lines 440, 447).

**Silent catches.** Several `catch { }` blocks swallow errors without logging (lines 229, 239, 291, 566–568, 579–581), treating unreadable dataset directories or malformed correction records as empty data rather than failures.

## React Frontend

Errors are thrown as plain `Error` objects and surfaced to the UI:
- `src/lib/api.ts` line 27 throws `new Error(typeof data?.error === 'string' ? data.error : \`Request failed (${res.status})\`)` when the backend returns a non-OK response.
- `src/lib/imageUtils.ts` throws `'Canvas context unavailable.'` when the canvas is missing (lines 35, 65).
- `src/lib/stagedQueueStorage.ts` line 133 throws when staged cover data is invalid.

There is no centralized error toast or retry policy at this layer; components handle these errors locally.

## Conventions Observed

1. **Python layer:** Domain failures use `EngineError` subclasses; I/O/validation failures use standard exceptions. All are converted to `HTTPException` in `engine/api.py` with explicit `status_code` and `detail`, preserving the original via `from exc`.
2. **Node layer:** Validation raises `new Error(message)`; handlers catch and return `{ error: message }` with appropriate `res.status(...)`. No global Express error middleware exists.
3. **Cross-service mapping:** The Express server translates FastAPI status codes, defaulting unknown upstream failures to `502` and timeouts to `504`.
4. **Graceful degradation:** Bare `except Exception` and `catch { }` blocks exist in both Python and Node code to keep scanning working even when models or datasets are corrupt.
5. **Frontend:** Errors bubble up as `Error` strings; the API client re-throws the backend's `error` string or a generic `Request failed (N)` message.