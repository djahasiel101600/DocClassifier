"""Deterministic field extraction from a recognised cover.

This is the same rule set the vision pipeline used, with two additions that the
geometry now makes possible:

*Label adjacency.* Forms print "Project Name : SANJOSECIS" or put the value on
the following line. Because every line has an id and a box, a label can be
matched against the squashed view and its value taken from the same line after
the colon or from the next line -- instead of regexing over a blob and hoping
the capture stopped at the right place.

*Re-spacing.* Free-text values come back as one capital run ("SANJOSECIS").
They are re-spaced through the lexicon and, when that fails, returned unchanged
with an uncertainty flag so the review panel can say so.
"""
from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import Any

from engine.lineset import LineSet, TextLine
from engine.normalize import (
    clean,
    fold_digits,
    load_lexicon,
    marker_present,
    respace_value,
    squash,
)

FIELD_NAMES = ("title", "unitCode", "seriesCode", "dateCoverage", "volumeInfo")

_BND_PATTERN = re.compile(r"BND[-\s]?(\d{4})(?!\d)", re.IGNORECASE)
_BND_LABEL_PATTERN = re.compile(r"BND[-\s]?(?:\d{4}|X{4})[a-z0-9]*", re.IGNORECASE)
_FILE_PATTERN = re.compile(r"\bFILE[ \t]*:?[ \t]*([^\r\n|]+)", re.IGNORECASE)
_FILE_VALUE_STOP_PATTERN = re.compile(
    r"(?:BND[-\s]?(?:\d{4}|X{4})(?!\d)|\bPRE[-\s]?PRINTED\s+STICKER\b|"
    r"\bQR(?:\s+(?:CODE|STICKER))?\b|\bCOA\s+COPY\b|\bCOPY\b|"
    r"\bORIGINAL\b|\bCHECK\b|\bVOLUME\b|\bVOL\.?\b|\bPART\b)",
    re.IGNORECASE,
)
_FORM_REFERENCE_PATTERN = re.compile(
    r"\bFORM\s*(?:NO\.?\s*)?\d+(?:\s*REV(?:ISION)?\.?\s*\d+)?\b",
    re.IGNORECASE,
)
_STICKER_LABEL_TAIL_PATTERN = re.compile(
    r"\b(?:PRE[-\s]?PRINTED\s+STICKER|STICKER\s+(?:ID|CODE)|"
    r"QR(?:\s+(?:CODE|STICKER))?)\b.*$",
    re.IGNORECASE,
)
_GENERIC_CODE_VALUES = {"bnd", "file", "form", "rev", "revision", "series", "unit"}
_CHECK_RANGE_PATTERN = re.compile(
    r"\bCHECK\s*(?:NO\.?\s*)?(?:#\s*)?"
    r"(\d{5,8}\s*[-/]\s*\d{5,8}(?:\s*/\s*\d{5,8}\s*[-/]\s*\d{5,8})*)",
    re.IGNORECASE,
)
_DATE_PATTERN = re.compile(
    # A de-spaced transcript prints "MAY1-31,2026" and "JANUARY16-31,2026", so
    # the month cannot be word-anchored on either side and the day may abut it.
    r"(?<![A-Za-z])(?P<month>JANUARY|FEBRUARY|MARCH|APRIL|MAY|JUNE|JULY|AUGUST|"
    r"SEPTEMBER|OCTOBER|NOVEMBER|DECEMBER)(?![A-Za-z])"
    r"(?:[ \t]*(?P<start>\d{1,2})\s*(?:[-–]\s*(?P<end>\d{1,2}))?)?"
    r"\s*,?\s*(?P<year>(?:19|20)\d{2})\b",
    re.IGNORECASE,
)
# The reader also drops the hyphen and comma that separate a day range, so
# "JANUARY16-31,2026" arrives as one run of digits: JANUARY 1631 2026. Both day
# numbers are still printed, so the run is split back into a range -- but only
# when the split is an ordered pair of calendar days.
_DENSE_DATE_PATTERN = re.compile(
    r"(?<![A-Za-z])(?P<month>JANUARY|FEBRUARY|MARCH|APRIL|MAY|JUNE|JULY|AUGUST|"
    r"SEPTEMBER|OCTOBER|NOVEMBER|DECEMBER)(?![A-Za-z])"
    r"[ \t]*(?P<body>\d{3,4})\s*,?\s*(?P<year>(?:19|20)\d{2})\b",
    re.IGNORECASE,
)
# The fund codes are a closed set, so the glyph confusions the reader makes
# inside them are tolerated: "FUND 501 C0B" (a zero for the O) and "5O1 COB"
# (an O for the zero). Nothing else about the line is relaxed.
_FUND_CODE = r"5[0O]1\s*(?:CARP(?:\s*[I1][Cc])?|C[0O][Bb]|LFP[5S])"
_FUND_PATTERN = re.compile(rf"\bFUND\s*:?\s*({_FUND_CODE})\b", re.IGNORECASE)
_STANDALONE_SERIES_PATTERN = re.compile(
    rf"(?m)^[ \t]*({_FUND_CODE})[ \t]*$",
    re.IGNORECASE,
)
_CONTRACT_PATTERN = re.compile(
    # The label and its value sit on separate lines on these forms, so exactly
    # one line break is allowed between them -- and no more, or the capture runs
    # off into the next field.
    r"(?im)^[ \t]*CONTRACT[ \t]*NO\.?[ \t]*(?:\r?\n[ \t]*)?:?[ \t]*(.+?)[ \t]*$"
)
_VOLUME_DETAIL_PATTERN = re.compile(
    r"\b(?:SINGLE\s+VOLUME|(?:VOLUME|VOL\.?|PART|BOOK)\s*"
    r"(?:NO\.?\s*)?[A-Z0-9]+(?:\s*(?:OF|/)\s*[A-Z0-9]+)?)\b",
    re.IGNORECASE,
)
# Office stamps, most specific first. SDN is matched first so the shared form
# control number ("NIA13ASDI-FS-CU-004-00") cannot route an SDN cover to ASDI.
# The codes are searched as bare substrings because a de-spaced transcript joins
# them to their neighbours ("NIASDN,SURIGAO", "NIASDI13ASDI-FS").
_UNITS = (
    (re.compile(r"SDN|DINAGAT", re.IGNORECASE), "NIA SDN"),
    (re.compile(r"ASDI", re.IGNORECASE), "ASDI IMO"),
)
_CANONICAL_TITLES = {
    "REPORT_CHECK_ISSUED": "Report of Check Issued",
    "REPORT_LIQUIDATION": "Report of Liquidation",
    "REPORT_ADA": "Report of Advice to Debit Account Issued",
    "EQUIPMENT_MONTHLY": "Equipment Monthly Report",
    "FUEL_TRIP_TICKET": "Report of Fuel Consumption and Driver's Trip Tickets",
    # Project folders are titled by the project on the cover; this is the
    # fallback label for the rare cover that names no project.
    "CONSTRUCTION_PROJECT": "Construction Project File",
}
_PROJECT_NAME_PATTERN = re.compile(
    r"(?im)^[ \t]*PROJECT[ \t]*NAME[ \t]*(?:\r?\n[ \t]*)?:?[ \t]*(.+?)[ \t]*$"
)
# A de-spaced transcript ends the heading in "...IRRIGATIONPROJECT", so the
# keyword cannot be word-anchored either.
_PROJECT_HEADING_PATTERN = re.compile(r"(?m)^[ \t]*([A-Z][A-Z0-9 .'\-]{3,}PROJECT)[ \t]*$")
_CANONICAL_FUNDS = {"501 CARP IC", "501 COB", "501 LFPS"}

# Labels whose value is read by geometry rather than by a regex capture. The
# label is compared in squashed form so "PROJECT NAME", "PROJECTNAME" and
# "Project\nName" all collapse to the same needle.
_LABEL_PROJECT_NAME = "PROJECTNAME"
_LABEL_CONTRACT_NO = "CONTRACTNO"


@dataclass
class Extraction:
    fields: dict[str, str] = field(default_factory=lambda: {name: "" for name in FIELD_NAMES})
    bnd_id: str | None = None
    evidence: dict[str, dict[str, Any]] = field(default_factory=dict)
    uncertain_spacing: set[str] = field(default_factory=set)

    def record(self, field_name: str, rule: str, line_ids: list[int]) -> None:
        self.evidence[field_name] = {"lineIds": line_ids, "rule": rule}


def read_fields(lineset: LineSet, document_type: str) -> Extraction:
    """Read every field the rules can prove from a recognised cover."""
    result = Extraction()
    text = fold_digits(lineset.spaced)
    lexicon = load_lexicon()

    _read_date(result, text, lineset)
    _read_series(result, text, lineset, document_type, lexicon)
    _read_unit(result, text, lineset)
    _read_title(result, text, lineset, document_type, lexicon)

    volume_info, bnd_id = _volume_info(text, document_type)
    result.fields["volumeInfo"] = volume_info
    result.bnd_id = bnd_id
    if volume_info:
        result.record("volumeInfo", "stamp_markers", _evidence(lineset, volume_info))

    for line_ids in [entry.get("lineIds", []) for entry in result.evidence.values()]:
        for line_id in line_ids:
            line = lineset.line(line_id)
            if line and line.score < 0.6:
                result.uncertain_spacing.add("low_score")
    return result


# -- individual fields ------------------------------------------------------


def _read_date(result: Extraction, text: str, lineset: LineSet) -> None:
    values: list[str] = []
    first_line: list[int] = []
    for match in _DATE_PATTERN.finditer(text):
        value = _date_value(match)
        if value and value not in values:
            values.append(value)
            if not first_line:
                first_line = _evidence(lineset, match.group(0))
    if not values:
        # Only consulted when no printed range was legible, so a reader that
        # dropped the separators cannot add a second period to a cover that
        # already stated one.
        for match in _DENSE_DATE_PATTERN.finditer(text):
            days = _split_dense_days(match.group("body"))
            if not days:
                continue
            value = (
                f"{match.group('month').title()} {days[0]}-{days[1]}, "
                f"{match.group('year')}"
            )
            if value not in values:
                values.append(value)
                first_line = _evidence(lineset, match.group(0))
            break
    # Two different periods printed on one cover is genuinely ambiguous.
    if len(values) == 1:
        result.fields["dateCoverage"] = values[0]
        result.record("dateCoverage", "date_pattern", first_line)


def _date_value(match: re.Match[str]) -> str | None:
    month = match.group("month").title()
    start = match.group("start")
    end = match.group("end")
    year = match.group("year")
    if start and not 1 <= int(start) <= 31:
        return None
    if end and (not 1 <= int(end) <= 31 or int(start or 0) > int(end)):
        return None
    if start and end:
        return f"{month} {int(start)}-{int(end)}, {year}"
    if start:
        return f"{month} {int(start)}, {year}"
    return f"{month}, {year}"


def _split_dense_days(body: str) -> tuple[int, int] | None:
    """Split a fused day range ("1631") into an ordered pair, or give up.

    Ambiguous input is rejected rather than guessed: both halves have to be
    calendar days and the first must not exceed the second, which is what
    throws out "1"+"631" without any extra knowledge of the form.
    """
    candidates = []
    for cut in range(1, len(body)):
        try:
            start, end = int(body[:cut]), int(body[cut:])
        except ValueError:
            continue
        if 1 <= start <= 31 and 1 <= end <= 31 and start <= end:
            candidates.append((start, end))
    return candidates[0] if len(candidates) == 1 else None


def _read_series(
    result: Extraction,
    text: str,
    lineset: LineSet,
    document_type: str,
    lexicon: frozenset[str],
) -> None:
    fund_match = _FUND_PATTERN.search(text) or _STANDALONE_SERIES_PATTERN.search(text)
    if fund_match:
        result.fields["seriesCode"] = _normalize_fund(fund_match.group(1))
        result.record("seriesCode", "fund_stamp", _evidence(lineset, fund_match.group(0)))
        return
    if document_type != "CONSTRUCTION_PROJECT":
        return

    value = ""
    line_ids: list[int] = []
    match = _CONTRACT_PATTERN.search(text)
    if match:
        value = clean(match.group(1))
        line_ids = _evidence(lineset, value)
    if not value:
        adjacent, line_ids = label_adjacent_value(lineset, _LABEL_CONTRACT_NO)
        if adjacent:
            value = adjacent
    if value:
        respaced, certain = respace_value(value, lexicon)
        result.fields["seriesCode"] = respaced
        if not certain:
            result.uncertain_spacing.add("seriesCode")
        result.record("seriesCode", "contract_label", line_ids)


def _read_unit(result: Extraction, text: str, lineset: LineSet) -> None:
    for pattern, unit_code in _UNITS:
        match = pattern.search(text)
        if match:
            result.fields["unitCode"] = unit_code
            result.record("unitCode", "office_stamp", _evidence(lineset, match.group(0)))
            break


def _read_title(
    result: Extraction,
    text: str,
    lineset: LineSet,
    document_type: str,
    lexicon: frozenset[str],
) -> None:
    canonical = _CANONICAL_TITLES.get(document_type)
    if canonical:
        result.fields["title"] = canonical
        result.record("title", "canonical_title", [])
    if document_type != "CONSTRUCTION_PROJECT":
        return

    value = ""
    line_ids: list[int] = []
    labeled = _PROJECT_NAME_PATTERN.search(text)
    if labeled:
        value = clean(labeled.group(1))
        line_ids = _evidence(lineset, value)
    if not value:
        adjacent, line_ids = label_adjacent_value(lineset, _LABEL_PROJECT_NAME)
        if adjacent:
            value = adjacent
    if not value:
        for match in _PROJECT_HEADING_PATTERN.finditer(text):
            candidate = clean(match.group(1))
            # The generic folder label is a fallback, never a project name -- and
            # a de-spaced transcript drops the space between those two words.
            if not candidate or squash(candidate).startswith("CONSTRUCTIONPROJECT"):
                continue
            value = candidate
            line_ids = _evidence(lineset, value)
            break
    if not value:
        return

    respaced, certain = respace_value(value, lexicon)
    result.fields["title"] = respaced
    if not certain:
        result.uncertain_spacing.add("title")
    result.record("title", "project_label", line_ids)


def _normalize_fund(value: str) -> str:
    normalized = re.sub(r"\s+", " ", value).strip().upper()
    compact = re.sub(r"\s+", "", normalized)
    # Repair the glyph confusions inside the code before the lookup. The keys
    # below are the only funds that exist, so a repair cannot invent one.
    compact = (
        compact.replace("5O1", "501")
        .replace("C0B", "COB")
        .replace("CARP1C", "CARPIC")
        .replace("LFP5", "LFPS")
    )
    canonical = {
        "501CARP": "501 CARP IC",
        "501CARPIC": "501 CARP IC",
        "501COB": "501 COB",
        "501LFPS": "501 LFPS",
    }
    return canonical.get(compact, normalized)


# -- volume / stamp detail --------------------------------------------------


def _volume_info(source_text: str, document_type: str) -> tuple[str, str | None]:
    view = fold_digits(source_text)
    ordered_parts: list[str] = []
    bnd_match = _BND_PATTERN.search(view)
    bnd_id = f"BND-{bnd_match.group(1)}" if bnd_match else None

    file_value = _extract_file_indicator(source_text)
    if file_value:
        ordered_parts.append(f"FILE: {file_value}")
    if bnd_id:
        ordered_parts.append(bnd_id)

    if document_type == "REPORT_CHECK_ISSUED":
        check_match = _CHECK_RANGE_PATTERN.search(view)
        if check_match:
            check_range = re.sub(r"\s+", "", check_match.group(1))
            ordered_parts.append(f"CHECK #{check_range}")

    # Covers stamp the copy as "COA COPY", "COA ORIGINAL FILE", or a bare
    # "COPY"/"ORIGINAL"; COA is the copy destination and is recorded on its own.
    if marker_present(source_text, "COACOPY"):
        ordered_parts.append("COA COPY")
    else:
        # "FILE: COA" already records COA as the file value; do not repeat it.
        file_is_coa = bool(file_value) and file_value.strip().casefold() == "coa"
        if marker_present(source_text, "COA") and not file_is_coa:
            ordered_parts.append("COA")
        if marker_present(source_text, "COPY"):
            ordered_parts.append("COPY")
    if marker_present(source_text, "ORIGINAL"):
        ordered_parts.append("ORIGINAL")

    seen = {value.casefold() for value in ordered_parts}
    for match in _VOLUME_DETAIL_PATTERN.finditer(view):
        part = re.sub(r"\s+", " ", match.group(0)).strip()
        if part.casefold() not in seen:
            ordered_parts.append(part)
            seen.add(part.casefold())

    return " | ".join(ordered_parts), bnd_id


def _extract_file_indicator(text: str) -> str:
    for match in _FILE_PATTERN.finditer(text):
        value = match.group(1)
        stop_match = _FILE_VALUE_STOP_PATTERN.search(value)
        if stop_match:
            value = value[: stop_match.start()]
        value = re.sub(r"#", "", value)
        value = re.sub(r"\s+", " ", value).strip(" :|,;.-")
        if (
            value
            and len(value) <= 30
            and re.fullmatch(r"[A-Z0-9]+(?:[ /-][A-Z0-9]+)*", value, re.IGNORECASE)
        ):
            return value
    return ""


# -- geometry helpers -------------------------------------------------------


def label_adjacent_value(
    lineset: LineSet,
    needle: str,
) -> tuple[str, list[int]]:
    """Read the value that belongs to a label, using the line geometry.

    A form either prints the value after a colon on the same line or directly
    beneath the label. The label is compared in squashed form, so spacing in the
    recognised text does not matter.
    """
    for index, line in enumerate(lineset.lines):
        if needle not in squash(line.text):
            continue
        if ":" in line.text:
            tail = clean(line.text.split(":", 1)[1])
            if tail and squash(tail) != needle:
                return tail, [line.id]
        for following in lineset.lines[index + 1 : index + 3]:
            value = following.text.strip()
            if not value:
                continue
            # These forms print the colon at the start of the value line
            # (":SANJOSECIS"), so strip it before deciding what the line is.
            if value.startswith(":"):
                value = clean(value[1:])
                if value and not _looks_like_label(value):
                    return value, [following.id]
                break
            if _looks_like_label(value):
                break
            return value, [following.id]
    return "", []


def _looks_like_label(text: str) -> bool:
    compact = squash(text)
    return compact.endswith("NAME") or compact.endswith("NO") or compact.endswith("DESCRIPTION")


def _evidence(lineset: LineSet, needle: str) -> list[int]:
    target = squash(needle)
    if not target:
        return []
    return [line.id for line in lineset.lines if target and target in squash(line.text)]
