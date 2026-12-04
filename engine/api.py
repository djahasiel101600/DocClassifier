"""HTTP surface of the extraction engine.

Deliberately narrow: one health probe, one warmup, one process call and one
training call. Everything the scanner needs about *what* the engine is comes
back on ``/health`` so the Express layer never has to guess at model names or
device settings.
"""
from __future__ import annotations

import json
import time
from pathlib import Path
from typing import Any

from fastapi import APIRouter, Body, File, Form, HTTPException, UploadFile

from engine import __version__
from engine.paddle_engine import EngineError
from engine.pipeline import get_engine, process_image
from engine.preprocess import max_dimension

router = APIRouter()

MAX_UPLOAD_BYTES = 12 * 1024 * 1024
ALLOWED_SUFFIXES = {".jpg", ".jpeg", ".png", ".webp"}


@router.get("/health")
def health() -> dict[str, Any]:
    engine = get_engine()
    info = engine.info
    return {
        "status": "ok",
        "service": "docclassifier-engine",
        "version": __version__,
        "engine": info.as_dict(),
        "maxDimension": max_dimension(),
        "datasetPath": str(_dataset_dir()),
        "modelsPath": str(Path(__file__).resolve().parent / "models"),
    }


@router.post("/warmup")
def warmup() -> dict[str, Any]:
    """Load the models once so the first scanned cover is not penalised."""
    engine = get_engine()
    started = time.perf_counter()
    try:
        engine.warm()
    except EngineError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    return {
        "loaded": True,
        "ms": int((time.perf_counter() - started) * 1000),
        "engine": engine.info.as_dict(),
    }


@router.post("/process")
def process(
    file: UploadFile = File(...),
    schemas_json: str | None = Form(default=None),
) -> dict[str, Any]:
    filename = Path(file.filename or "upload.jpg")
    if filename.suffix.lower() not in ALLOWED_SUFFIXES:
        raise HTTPException(status_code=415, detail="Upload a JPEG, PNG, or WebP image.")

    content = file.file.read(MAX_UPLOAD_BYTES + 1)
    if not content:
        raise HTTPException(status_code=400, detail="The uploaded image is empty.")
    if len(content) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="Image size must not exceed 12 MB.")

    schemas: list[dict[str, Any]] | None = None
    if isinstance(schemas_json, str) and schemas_json:
        if len(schemas_json) > 100_000:
            raise HTTPException(status_code=413, detail="Document schema payload is too large.")
        try:
            schemas = json.loads(schemas_json)
        except json.JSONDecodeError as exc:
            raise HTTPException(status_code=422, detail=f"Invalid document schemas: {exc}") from exc
        if not isinstance(schemas, list):
            raise HTTPException(status_code=422, detail="Document schemas must be a list.")

    try:
        return process_image(content, document_schemas=schemas)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except EngineError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@router.post("/train")
def train(payload: dict[str, Any] | None = Body(default=None)) -> dict[str, Any]:
    """Refit the optional classifier on the shipped corpus plus corrections."""
    from engine.train import train_classifier

    try:
        return train_classifier(_dataset_dir(payload))
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@router.post("/lexicon")
def lexicon(payload: dict[str, Any] | None = Body(default=None)) -> dict[str, Any]:
    """Fold the words a clerk typed into the re-spacing vocabulary."""
    from engine.dataset import rebuild_lexicon
    from engine.normalize import LEXICON_PATH

    try:
        return rebuild_lexicon(_dataset_dir(payload), LEXICON_PATH)
    except OSError as exc:
        raise HTTPException(status_code=500, detail=f"The lexicon could not be written: {exc}") from exc


def _dataset_dir(payload: dict[str, Any] | None = None) -> Path:
    import os

    requested = str((payload or {}).get("datasetPath") or "").strip()
    if requested:
        return Path(requested)
    configured = os.getenv("ENGINE_DATASET_DIR", "").strip()
    if configured:
        return Path(configured)
    return Path(__file__).resolve().parent.parent / "dataset"
