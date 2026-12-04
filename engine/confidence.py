"""Per-field confidence and the review decision.

With no language model in the loop, the only way a wrong value can be hidden is
if the pipeline reports more confidence than it earned. So every value is
assessed against three pieces of evidence -- the recogniser's score on the line
it came from, whether the rule that produced it is exact or heuristic, and
whether the free-text re-spacer was able to segment it -- and anything short of
clean produces an explicit review reason.

The overall rating is deliberately capped at ``medium``. Field-level accuracy
has not been calibrated on a blind set yet, so a cover must never advertise high
confidence in the UI.
"""
from __future__ import annotations

from dataclasses import dataclass, field

from engine.extract import Extraction
from engine.lineset import LineSet

LOW_LINE_SCORE = 0.6
HIGH_LINE_SCORE = 0.85

# Fields a filing clerk must have. A blank unit or fund is normal on many NIA
# covers, so an empty value is only a review reason for the title.
REQUIRED_FIELDS = ("title",)

HEURISTIC_RULES = {"project_label", "contract_label", "stamp_markers"}


@dataclass
class Assessment:
    confidence: str
    reasons: list[str] = field(default_factory=list)
    field_scores: dict[str, str] = field(default_factory=dict)


def assess(
    extraction: Extraction,
    lineset: LineSet,
    document_type: str,
    type_line_ids: list[int],
    *,
    from_model: bool = False,
) -> Assessment:
    reasons: list[str] = []
    field_scores: dict[str, str] = {}

    if lineset.blank:
        return Assessment(
            confidence="low",
            reasons=["blank_cover"],
            field_scores={name: "low" for name in extraction.fields},
        )

    if document_type == "UNKNOWN":
        reasons.append("unknown_type")
    elif from_model:
        # A rule hit is something printed on the cover. A trained classifier
        # label is a guess with a margin attached: it cannot decline a layout it
        # was never taught, so its verdict is the one kind that could be wrong
        # without anyone noticing. Always ask the clerk.
        reasons.append("low_confidence:documentType")

    for name in REQUIRED_FIELDS:
        if not extraction.fields.get(name, "").strip():
            reasons.append(f"field_missing:{name}")

    reasons.extend(_stamp_reasons(extraction.fields.get("volumeInfo", "")))

    for name in ("title", "seriesCode"):
        if name in extraction.uncertain_spacing:
            reasons.append(f"spacing_uncertain:{name}")

    for name, value in extraction.fields.items():
        if not value.strip():
            field_scores[name] = ""
            continue
        entry = extraction.evidence.get(name, {})
        line_ids = entry.get("lineIds", []) or (
            type_line_ids if name == "title" and not entry else []
        )
        scores = [lineset.line(line_id).score for line_id in line_ids if lineset.line(line_id)]
        worst = min(scores) if scores else 1.0
        heuristic = str(entry.get("rule", "")) in HEURISTIC_RULES
        uncertain = name in extraction.uncertain_spacing

        if worst < LOW_LINE_SCORE or uncertain:
            field_scores[name] = "low"
            reasons.append(f"low_confidence:{name}")
        elif heuristic or worst < HIGH_LINE_SCORE:
            field_scores[name] = "medium"
        else:
            field_scores[name] = "high"

    if any(score == "low" for score in field_scores.values()):
        confidence = "low"
    elif reasons or any(score == "medium" for score in field_scores.values()):
        confidence = "medium"
    else:
        confidence = "medium"  # capped until blind-set calibration exists

    deduped = list(dict.fromkeys(reasons))
    return Assessment(confidence=confidence, reasons=deduped, field_scores=field_scores)


def _stamp_reasons(volume_info: str) -> list[str]:
    """The stamp mark a partly read volume is missing, if any.

    A cover in this registry is stamped with both marks -- the COA copy and the
    original -- so a volume that yields one and not the other means the reader
    lost the second. That is the failure mode a human never notices, because the
    value still looks complete; naming the lost mark is what turns it into a
    review instead of a silent omission. ``FILE: COA`` is the file the binder
    belongs to, not a stamp, so it is excluded.
    """
    stamps = {
        part.strip().casefold()
        for part in volume_info.split("|")
        if part.strip() and not part.strip().upper().startswith("FILE")
    }
    if not stamps:
        return []
    has_coa = bool(stamps & {"coa", "coa copy", "copy"})
    has_original = "original" in stamps
    if has_coa and not has_original:
        return ["volume_stamp_incomplete:ORIGINAL"]
    if has_original and not has_coa:
        return ["volume_stamp_incomplete:COA"]
    return []


def facts_from(assessment: Assessment, lineset: LineSet) -> list[str]:
    """One-line, clerk-readable notes that explain the rating."""
    facts: list[str] = []
    if lineset.blank:
        facts.append("No printed text was recognised on this cover; the page appears blank or faded.")
        return facts
    if "unknown_type" in assessment.reasons:
        facts.append("The cover text did not match any known document type.")
    if lineset.mean_score:
        facts.append(
            f"Recognised {len(lineset.lines)} line(s) at ~{lineset.mean_score:.0%} mean confidence."
        )
    for reason in assessment.reasons:
        kind, _, detail = reason.partition(":")
        if kind == "field_missing":
            facts.append(f"No {detail} could be read from the cover.")
        elif kind == "spacing_uncertain":
            facts.append(f"The {detail} was read but its word spacing could not be recovered.")
        elif kind == "low_confidence" and detail == "documentType":
            facts.append(
                "The document type came from the trained classifier rather than a rule, "
                "so check it against the cover before filing."
            )
        elif kind == "volume_stamp_incomplete":
            facts.append(
                f"Only one volume stamp was read; the {detail} mark is missing from the "
                "cover, so check it before filing."
            )
        elif kind == "low_confidence":
            facts.append(f"The {detail} came from faint or heuristic evidence; check it against the cover.")
    return facts
