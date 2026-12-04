"""Orchestration: image bytes in, validated DocumentResult out.

The order is fixed and each step only has one job:

    preprocess -> engine read -> classify -> extract -> assess -> validate

There is no second inference pass and no retry that calls a remote model, so a
failure has to be a real one: either the engine cannot load (503) or the image
cannot be decoded (422). A blank or faded cover is not a failure, it is a low
confidence result with a review reason.
"""
from __future__ import annotations

import os
import time
from functools import lru_cache
from typing import Any

from pydantic import ValidationError

from engine.classify import classify
from engine.confidence import assess, facts_from
from engine.extract import FIELD_NAMES, read_fields
from engine.lineset import LineSet
from engine.paddle_engine import Engine, EngineError, FakeEngine, PaddleEngine
from engine.preprocess import preprocess
from engine.schema import DocumentResult, EngineModel


@lru_cache(maxsize=1)
def get_engine() -> Engine:
    """The process-wide engine.

    ``ENGINE_FAKE=1`` swaps in a fixture reader so the whole HTTP and UI path can
    be exercised on a machine without Paddle installed. The fake returns whatever
    ``ENGINE_FAKE_ROWS`` points at, or an empty page.
    """
    if os.getenv("ENGINE_FAKE", "").strip().lower() in {"1", "true", "yes", "on"}:
        return FakeEngine(rows=_fake_rows())
    return PaddleEngine()


def _fake_rows() -> list[tuple[str, float, tuple[int, int, int, int]]]:
    path = os.getenv("ENGINE_FAKE_ROWS", "").strip()
    if not path:
        return []
    import json
    from pathlib import Path

    try:
        raw = json.loads(Path(path).read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return []
    rows: list[tuple[str, float, tuple[int, int, int, int]]] = []
    for index, entry in enumerate(raw if isinstance(raw, list) else []):
        text = str(entry.get("text", ""))
        score = float(entry.get("score", 0.95))
        top = 40 + index * 40
        rows.append((text, score, (60, top, 60 + 12 * len(text), top + 30)))
    return rows

def process_image(
    image_bytes: bytes,
    *,
    engine: Engine | None = None,
    document_schemas: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """Read one cover and return the response payload."""
    reader = engine or get_engine()
    image = preprocess(image_bytes)

    started = time.perf_counter()
    try:
        lineset = reader.read(image)
    except EngineError:
        raise
    elapsed_ms = int((time.perf_counter() - started) * 1000)
    engine_ms = int(getattr(reader, "last_ms", 0) or elapsed_ms)

    return build_result(
        lineset,
        document_schemas=document_schemas,
        engine_info=reader.info,
        engine_ms=engine_ms,
    )


def build_result(
    lineset: LineSet,
    *,
    document_schemas: list[dict[str, Any]] | None = None,
    engine_info: Any = None,
    engine_ms: int = 0,
) -> dict[str, Any]:
    """Turn a recognised page into the API payload (also used by tests)."""
    classification = classify(lineset, document_schemas)
    document_type = classification.document_type
    type_confidence = classification.confidence
    type_line_ids = classification.line_ids
    matched_schema = next(
        (schema for schema in document_schemas or [] if schema.get("documentType") == document_type),
        None,
    )
    metadata_fields = matched_schema.get("fields", []) if matched_schema else []

    extraction = read_fields(lineset, document_type)
    assessment = assess(
        extraction,
        lineset,
        document_type,
        type_line_ids,
        from_model=classification.from_model,
    )

    payload: dict[str, Any] = {
        name: extraction.fields.get(name, "") for name in FIELD_NAMES
    }
    payload.update(
        {
            "suggestedCategoryPrefix": document_type if document_type != "UNKNOWN" else "",
            "rawCoverText": lineset.spaced,
            "confidence": assessment.confidence,
            "confidenceReason": " ".join(facts_from(assessment, lineset)),
            "documentType": document_type,
            "typeConfidence": round(float(type_confidence), 3),
            "reviewReasons": assessment.reasons,
            "fieldEvidence": extraction.evidence,
            "fieldScores": assessment.field_scores,
            "lines": lineset.to_dicts(),
            "engine": EngineModel(
                name=getattr(engine_info, "name", "unknown"),
                version=getattr(engine_info, "version", "unknown"),
                models=list(getattr(engine_info, "models", ()) or []),
                device=getattr(engine_info, "device", "cpu"),
                ms=engine_ms,
                pageRotation=lineset.page_rotation,
                width=lineset.width,
                height=lineset.height,
            ),
        }
    )

    # Document-specific metadata is always empty now: there is no model writing
    # guesses into it. The keys stay so the existing metadata editor round-trips.
    metadata_values = {field["key"]: "" for field in metadata_fields}
    payload["metadata"] = metadata_values

    try:
        result = DocumentResult.model_validate(payload)
    except ValidationError as exc:
        raise ValueError(f"Extracted fields do not match the output schema: {exc}") from exc

    data = result.model_dump()
    if matched_schema is not None:
        data.update(
            {
                "documentType": document_type,
                "schemaVersion": matched_schema.get("schemaVersion"),
                "metadata": metadata_values,
                "metadataSchema": metadata_fields,
            }
        )
    return data
