from __future__ import annotations

import math
import re
from pathlib import Path
from typing import Any

DOCUMENT_TYPES = {
    "REPORT_CHECK_ISSUED",
    "REPORT_LIQUIDATION",
    "REPORT_ADA",
    "EQUIPMENT_MONTHLY",
    "FUEL_TRIP_TICKET",
    "CONSTRUCTION_PROJECT",
}
MODEL_ARTIFACT_DIR = Path(__file__).resolve().parent / "artifacts"

_RULES: tuple[tuple[str, re.Pattern[str]], ...] = (
    ("REPORT_CHECK_ISSUED", re.compile(r"\bCHECKS?\s+ISSUED\b", re.IGNORECASE)),
    ("REPORT_LIQUIDATION", re.compile(r"\bLIQUIDATION\b", re.IGNORECASE)),
    ("REPORT_ADA", re.compile(r"\bADVICE\s+TO\s+DEBIT\b", re.IGNORECASE)),
    ("EQUIPMENT_MONTHLY", re.compile(r"\bEQUIPMENT\s+MONTHLY\b", re.IGNORECASE)),
    (
        "FUEL_TRIP_TICKET",
        re.compile(r"\bFUEL\b.*\bTRIP\b|\bTRIP\b.*\bFUEL\b", re.IGNORECASE | re.DOTALL),
    ),
    (
        "CONSTRUCTION_PROJECT",
        re.compile(
            r"\bALONTO\b|\bPROJECT\s+NAME\b|\bCONTRACT\s+NO\.?\b|"
            r"\bCONSTRUCTION\s+PROJECT\s+FILE\b",
            re.IGNORECASE,
        ),
    ),
)


def classify_by_rules(raw_text: str) -> str | None:
    text = raw_text.strip()
    if not text:
        return None
    for label, pattern in _RULES:
        if pattern.search(text):
            return label
    return None


def _ml_fallback(raw_text: str) -> tuple[str, float] | None:
    model_path = MODEL_ARTIFACT_DIR / "model.pkl"
    vectorizer_path = MODEL_ARTIFACT_DIR / "vectorizer.pkl"
    if not model_path.is_file() or not vectorizer_path.is_file():
        return None

    import pickle

    with model_path.open("rb") as model_file:
        model: Any = pickle.load(model_file)
    with vectorizer_path.open("rb") as vectorizer_file:
        vectorizer: Any = pickle.load(vectorizer_file)

    transformed = vectorizer.transform([raw_text])
    scores = model.decision_function(transformed)
    classes = list(model.classes_)
    if len(classes) == 2 and getattr(scores, "ndim", 1) == 1:
        positive_score = float(scores[0])
        ranked_scores = [(-positive_score, classes[0]), (positive_score, classes[1])]
    else:
        flat_scores = scores[0].tolist()
        ranked_scores = list(zip(flat_scores, classes))

    ranked_scores.sort(reverse=True, key=lambda pair: pair[0])
    best_score, label = ranked_scores[0]
    margin = best_score - ranked_scores[1][0] if len(ranked_scores) > 1 else best_score
    estimated_confidence = 1.0 / (1.0 + math.exp(-max(0.0, margin)))
    return str(label), estimated_confidence


def classify_document_type(raw_text: str) -> tuple[str, float]:
    """Apply deterministic cover-text rules, then the trained SVM if available.

    The SVM score is a margin-based estimate, not a calibrated probability.
    """
    text = raw_text.strip()
    if not text:
        return "UNKNOWN", 0.0

    rule_label = classify_by_rules(text)
    if rule_label:
        return rule_label, 0.99

    fallback = _ml_fallback(text)
    return fallback if fallback is not None else ("UNKNOWN", 0.0)
