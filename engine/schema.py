"""The response contract.

``extra="forbid"`` is deliberate: it means a computed value that was not
declared here fails loudly at validation time instead of being silently dropped
before it reaches the scanner. Every new field must be added here first.
"""
from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field


class TextLineModel(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: int
    text: str
    score: float
    box: list[int]
    rotation: float = 0.0


class EngineModel(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str
    version: str
    models: list[str] = Field(default_factory=list)
    device: str = "cpu"
    ms: int = 0
    pageRotation: float = 0.0
    # Pixel size of the image these boxes were measured against. The review panel
    # converts box coordinates to percentages with these, so omitting them would
    # put every highlight in the wrong place.
    width: int = 0
    height: int = 0


class DocumentResult(BaseModel):
    """One processed cover, as the Express server and the UI consume it."""

    model_config = ConfigDict(extra="forbid")

    # -- the five fields a clerk files on
    title: str = ""
    unitCode: str = ""
    seriesCode: str = ""
    dateCoverage: str = ""
    volumeInfo: str = ""

    # -- routing / presentation the existing scanner already binds
    suggestedCategoryPrefix: str = ""
    matchedCategoryId: int | None = None
    rawCoverText: str = ""
    confidence: Literal["high", "medium", "low"] = "low"
    confidenceReason: str = ""

    # -- classification
    documentType: str = "UNKNOWN"
    typeConfidence: float = 0.0
    schemaVersion: int | None = None
    metadata: dict[str, str] = Field(default_factory=dict)
    metadataSchema: list[dict[str, Any]] = Field(default_factory=list)

    # -- evidence, the replacement for asking a model again
    reviewReasons: list[str] = Field(default_factory=list)
    fieldEvidence: dict[str, dict[str, Any]] = Field(default_factory=dict)
    fieldScores: dict[str, str] = Field(default_factory=dict)
    lines: list[TextLineModel] = Field(default_factory=list)
    engine: EngineModel
