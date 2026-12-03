from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict


class DocumentResult(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str
    unitCode: str
    seriesCode: str
    dateCoverage: str
    volumeInfo: str
    suggestedCategoryPrefix: str
    rawCoverText: str
    confidence: Literal["high", "medium", "low"]
    confidenceReason: str
