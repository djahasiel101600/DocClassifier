"""FastAPI entry point for the DocClassifier engine.

Run with::

    uvicorn engine.app:app --host 127.0.0.1 --port 8100

There is no provider switch and no network dependency: the only model this
service talks to is the PP-OCR set on local disk.
"""
from __future__ import annotations

from dotenv import load_dotenv
from fastapi import FastAPI

# Loaded before the router so ENGINE_* values are in place when the engine
# singleton is first built.
load_dotenv()

from engine.api import router  # noqa: E402  (import after env load by design)

app = FastAPI(
    title="DocClassifier Extraction Engine",
    version="0.1.0",
    description="PaddleOCR (PP-OCRv5) cover reader feeding deterministic NIA filing rules.",
)
app.include_router(router)
