from __future__ import annotations

import os
import tempfile
from pathlib import Path
from typing import Any

from fastapi import APIRouter, File, HTTPException, UploadFile

from src.classifier.train import DATASET_DIR, train_classifier
from src.ocr.pipeline import process_document

router = APIRouter()
MAX_UPLOAD_BYTES = 12 * 1024 * 1024
ALLOWED_SUFFIXES = {".jpg", ".jpeg", ".png", ".webp"}


@router.get("/health")
def health() -> dict[str, str | bool]:
    mock_enabled = os.getenv("GLM_OCR_MOCK", "").strip().lower() in {
        "1",
        "true",
        "yes",
        "on",
    }
    provider = "mock" if mock_enabled else os.getenv("OCR_PROVIDER", "ollama").strip().lower()
    model_by_provider = {
        "mock": "mock",
        "openrouter": os.getenv("OPENROUTER_MODEL", "openrouter/free"),
        "ollama": os.getenv("OLLAMA_MODEL", "glm-ocr:q8_0"),
    }
    return {
        "status": "ok",
        "provider": provider,
        "model": model_by_provider.get(provider, "unknown"),
        "datasetPath": str(DATASET_DIR),
    }


@router.post("/process")
def process_upload(file: UploadFile = File(...)) -> dict[str, str]:
    filename = Path(file.filename or "upload.jpg").name
    suffix = Path(filename).suffix.lower()
    if suffix not in ALLOWED_SUFFIXES:
        raise HTTPException(
            status_code=415,
            detail="Upload a JPEG, PNG, or WebP image.",
        )

    content = file.file.read(MAX_UPLOAD_BYTES + 1)
    if not content:
        raise HTTPException(status_code=400, detail="The uploaded image is empty.")
    if len(content) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="Image size must not exceed 12 MB.")

    mock_enabled = os.getenv("GLM_OCR_MOCK", "").strip().lower() in {
        "1",
        "true",
        "yes",
        "on",
    }
    provider = os.getenv("OCR_PROVIDER", "ollama").strip().lower()
    if not mock_enabled and provider not in {"ollama", "openrouter"}:
        raise HTTPException(
            status_code=500,
            detail='OCR_PROVIDER must be either "openrouter" or "ollama".',
        )
    if (
        not mock_enabled
        and provider == "openrouter"
        and not os.getenv("OPENROUTER_API_KEY", "").strip()
    ):
        raise HTTPException(
            status_code=503,
            detail="OPENROUTER_API_KEY is not configured on the OCR service.",
        )

    try:
        with tempfile.TemporaryDirectory(prefix="nia-document-") as temp_dir:
            image_path = Path(temp_dir) / filename
            image_path.write_bytes(content)
            return process_document(image_path)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc


@router.post("/train")
def train() -> dict[str, Any]:
    try:
        summary = train_classifier(DATASET_DIR)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    return {**summary, "datasetPath": str(DATASET_DIR)}
