"""Document-type classification from the recognised cover text.

Two passes over every cover, exactly as the previous pipeline did, because PP-OCR
output is not consistently spaced:

1. word-anchored rules against the readable view
2. the same rules against the squashed view, for covers printed in condensed
   capitals that the recogniser returned without gaps

Custom document types are matched by the keywords the clerk configured on the
schema. There is no model prompt to fall back on any more, so a custom type with
no keyword hit returns UNKNOWN and lands in review -- which is the honest
outcome, not a failure to hide.

The same applies to the optional trained classifier: it may only answer when it
clears its own decision boundary by a measured margin, and when it does answer
the result is marked as a model guess so the review step is forced.
"""
from __future__ import annotations

import math
import pickle
import re
from pathlib import Path
from typing import Any, NamedTuple

from engine.lineset import LineSet
from engine.normalize import squash

DOCUMENT_TYPES = {
    "REPORT_CHECK_ISSUED",
    "REPORT_LIQUIDATION",
    "REPORT_ADA",
    "EQUIPMENT_MONTHLY",
    "FUEL_TRIP_TICKET",
    "CONSTRUCTION_PROJECT",
}

MODEL_DIR = Path(__file__).resolve().parent / "models"
_MODEL_PATH = MODEL_DIR / "classifier.pkl"
_VECTORIZER_PATH = MODEL_DIR / "vectorizer.pkl"

# A linear model asked to tell six office layouts apart never learns to say
# "none of these", so the caller has to impose that for it. Measured on the
# shipped 36-cover corpus: pages belonging to none of the classes top out at
# -0.298 for their best class with a margin of at most 0.209, while covers the
# model has seen score 0.171 and up (median 0.719) with margins of 0.746 and up.
# Zero is the model's own one-vs-rest decision boundary, and 0.35 sits inside
# the measured gap between the two distributions.
MIN_DECISION_SCORE = 0.0
MIN_MARGIN = 0.35


class Classification(NamedTuple):
    """A type verdict, plus whether a rule or the trained model produced it.

    The distinction matters downstream: a rule hit is evidence from the page, a
    model label is a guess with a margin attached, and only the second kind has
    to be shown to a clerk rather than filed.
    """

    document_type: str
    confidence: float
    line_ids: list[int]
    from_model: bool = False


_RULES: tuple[tuple[str, re.Pattern[str]], ...] = (
    ("REPORT_CHECK_ISSUED", re.compile(r"\bCHECKS?\s+ISSUED\b", re.IGNORECASE)),
    ("REPORT_LIQUIDATION", re.compile(r"\bLIQUIDATION\b", re.IGNORECASE)),
    ("REPORT_ADA", re.compile(r"\bADVICE\s+TO\s+DEBIT\b", re.IGNORECASE)),
    ("EQUIPMENT_MONTHLY", re.compile(r"\bEQUIPMENT\s+MONTHLY\b", re.IGNORECASE)),
    ("FUEL_TRIP_TICKET", re.compile(r"\bFUEL\b.*\bTRIP\b|\bTRIP\b.*\bFUEL\b", re.IGNORECASE | re.DOTALL)),
    (
        "CONSTRUCTION_PROJECT",
        re.compile(
            r"\bALONTO\b|\bPROJECT\s+NAME\b|\bCONTRACT\s+NO\.?\b|"
            r"\bCONSTRUCTION\s+PROJECT\s+FILE\b",
            re.IGNORECASE,
        ),
    ),
)

# Same order, expressed against the squashed view so a de-spaced cover still
# classifies. A rule can only fire here on a run of capitals, which is why the
# patterns stay as tight as their spaced counterparts.
_SQUASHED_RULES: tuple[tuple[str, re.Pattern[str]], ...] = (
    ("REPORT_CHECK_ISSUED", re.compile(r"CHECKS?ISSUED")),
    ("REPORT_LIQUIDATION", re.compile(r"LIQUIDATION")),
    ("REPORT_ADA", re.compile(r"ADVICETODEBIT")),
    ("EQUIPMENT_MONTHLY", re.compile(r"EQUIPMENTMONTHLY")),
    ("FUEL_TRIP_TICKET", re.compile(r"FUEL.*TRIP|TRIP.*FUEL")),
    (
        "CONSTRUCTION_PROJECT",
        re.compile(r"ALONTO|PROJECTNAME|CONTRACTNO|CONSTRUCTIONPROJECTFILE"),
    ),
)


def classify(
    lineset: LineSet,
    document_schemas: list[dict[str, Any]] | None = None,
) -> Classification:
    """Return the type verdict with its confidence and evidence line ids."""
    if lineset.blank:
        return Classification("UNKNOWN", 0.0, [])

    spaced = lineset.spaced
    for label, pattern in _RULES:
        match = pattern.search(spaced)
        if match:
            return Classification(label, 0.99, _lines_for(lineset, match.group(0)))

    squashed = lineset.squashed
    for label, pattern in _SQUASHED_RULES:
        match = pattern.search(squashed)
        if match:
            return Classification(label, 0.97, _lines_for_squash(lineset, match.span()))

    custom = _custom_matches(spaced, squashed, document_schemas)
    if len(custom) == 1:
        label, line_ids = custom[0]
        return Classification(label, 0.85, line_ids)
    if len(custom) > 1:
        return Classification("UNKNOWN", 0.0, [])

    fallback = _linear_fallback(spaced)
    if fallback is not None:
        label, confidence = fallback
        return Classification(label, confidence, [], from_model=True)
    return Classification("UNKNOWN", 0.0, [])


def _custom_matches(
    spaced: str,
    squashed: str,
    document_schemas: list[dict[str, Any]] | None,
) -> list[tuple[str, list[int]]]:
    matches: dict[str, list[int]] = {}
    for schema in document_schemas or []:
        label = str(schema.get("documentType", ""))
        if not label or label in DOCUMENT_TYPES:
            continue
        for keyword in schema.get("detectionKeywords", []) or []:
            if not isinstance(keyword, str) or not keyword.strip():
                continue
            needle = keyword.strip()
            spaced_match = re.search(rf"(?<!\w){re.escape(needle)}(?!\w)", spaced, re.IGNORECASE)
            if spaced_match:
                matches.setdefault(label, []).extend(_ids_on_line(spaced, spaced_match.start()))
                break
            if squash(needle) and squash(needle) in squashed:
                matches.setdefault(label, [])
                break
    return [(label, ids) for label, ids in matches.items()]


def _linear_fallback(text: str) -> tuple[str, float] | None:
    """Optional trained classifier.

    No artifacts, or a verdict the model cannot defend, both mean no fallback:
    the caller turns ``None`` into UNKNOWN on a blank cover and into a guess
    clamped by the gate on everything else.
    """
    if not _MODEL_PATH.is_file() or not _VECTORIZER_PATH.is_file():
        return None
    try:
        with _MODEL_PATH.open("rb") as model_file:
            model = pickle.load(model_file)
        with _VECTORIZER_PATH.open("rb") as vectorizer_file:
            vectorizer = pickle.load(vectorizer_file)
        scores = model.decision_function(vectorizer.transform([text]))
        classes = list(model.classes_)
    except Exception:  # noqa: BLE001 - a stale artifact must not break a scan
        return None

    # A binary LinearSVC returns a single score, positive towards the second class.
    if len(classes) == 2 and getattr(scores, "ndim", 1) == 1:
        positive = float(scores[0])
        return _gate([(-positive, classes[0]), (positive, classes[1])])
    return _gate(list(zip(scores[0].tolist(), classes)))


def _gate(ranked: list[tuple[float, str]]) -> tuple[str, float] | None:
    """The winning label, or ``None`` when the model has not asserted one.

    Both conditions are needed. A score at or below zero means the class lost its
    own one-vs-rest comparison, and a thin margin means the runner-up is just as
    plausible; either way there is nothing here worth filing.

    ``confidence`` is the logistic of the margin. It orders candidates, it is not
    a calibrated probability -- nothing has been measured against a blind set --
    so it must not be presented to a clerk as one.
    """
    ordered = sorted(ranked, reverse=True, key=lambda pair: pair[0])
    best_score, label = ordered[0]
    margin = best_score - ordered[1][0] if len(ordered) > 1 else best_score
    if best_score <= MIN_DECISION_SCORE or margin < MIN_MARGIN:
        return None
    return str(label), round(1.0 / (1.0 + math.exp(-max(0.0, margin))), 3)


def _ids_on_line(text: str, index: int) -> list[int]:
    return [text.count("\n", 0, index)]


def _lines_for(lineset: LineSet, needle: str) -> list[int]:
    target = squash(needle)
    if not target:
        return []
    return [line.id for line in lineset.lines if target in squash(line.text)]


def _lines_for_squash(lineset: LineSet, span: tuple[int, int]) -> list[int]:
    start, end = span
    ids: list[int] = []
    for index in range(start, end):
        line = lineset.line_for_squash_index(index)
        if line and line.id not in ids:
            ids.append(line.id)
    return ids
