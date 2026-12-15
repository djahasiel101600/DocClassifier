---
kind: external_dependency
name: PaddleOCR PP-OCRv5 CPU OCR engine
slug: paddleocr
category: external_dependency
category_hints:
    - vendor_identity
    - client_constraint
scope:
    - '**'
---

### PaddleOCR (PP-OCRv5)

- **Role**: The only heavy dependency in the project; provides document orientation classification, textline detection, and recognition used by the six-layer read path (`preprocess → paddle_engine → lineset → classify → extract → confidence`).
- **Integration point**: `engine/paddle_engine.py` is the sole file that touches Paddle; the rest of the pipeline is engine-agnostic and can run against `FakeEngine` when `ENGINE_FAKE=1`.
- **Durable usage model**:
  - CPU-only: wheels are manylinux x86_64 only; the Dockerfile bakes weights into the image at build time so a records-room box with no internet does not fail on first run.
  - Weights land in `~/.paddlex/official_models`; inside the container the cache is written to `PADDLE_PDX_CACHE_HOME` (`/home/engine/.paddlex`) for the unprivileged `engine` user.
  - `ENGINE_DET_MODEL` defaults to `PP-OCRv5_mobile_det` and `ENGINE_REC_MODEL` to `PP-OCRv5_mobile_rec`; switching to the `server_*` variants is a config change, not a rewrite.
  - `ENGINE_CONCURRENCY` defaults to 1 because Paddle sessions are not thread-safe.
- **Verify exact API/params against official docs.**