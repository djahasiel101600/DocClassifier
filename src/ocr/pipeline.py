from __future__ import annotations

import json
import re
from functools import lru_cache
from pathlib import Path
from typing import Any

from pydantic import ValidationError

from src.classifier.rules import DOCUMENT_TYPES, classify_document_type
from src.ocr.client import GlmOcrClient, create_ocr_client
from src.ocr.image import preprocess_image
from src.ocr.prompts import PROMPTS_BY_TYPE, RAW_TEXT_PROMPT, TARGET_JSON_SCHEMA
from src.ocr.schema import DocumentResult

_BND_PATTERN = re.compile(r"\bBND[-\s]?(\d{4})\b", re.IGNORECASE)
_FILE_PATTERN = re.compile(r"\bFILE\s*:?\s*([^\r\n|]+)", re.IGNORECASE)
_CHECK_RANGE_PATTERN = re.compile(
    r"\bCHECK\s*(?:NO\.?\s*)?(?:#\s*)?"
    r"(\d{5,8}\s*[-/]\s*\d{5,8}(?:\s*/\s*\d{5,8}\s*[-/]\s*\d{5,8})*)",
    re.IGNORECASE,
)
_DATE_PATTERN = re.compile(
    r"\b(?P<month>JANUARY|FEBRUARY|MARCH|APRIL|MAY|JUNE|JULY|AUGUST|"
    r"SEPTEMBER|OCTOBER|NOVEMBER|DECEMBER)\b"
    r"(?:\s+(?P<start>\d{1,2})\s*(?:[-–]\s*(?P<end>\d{1,2}))?)?"
    r"\s*,?\s*(?P<year>(?:19|20)\d{2})\b",
    re.IGNORECASE,
)
_FUND_PATTERN = re.compile(
    r"\bFUND\s*:?\s*(501\s+(?:CARP\s+IC|COB|LFPS))\b",
    re.IGNORECASE,
)
_STANDALONE_SERIES_PATTERN = re.compile(
    r"(?m)^\s*(501\s+(?:CARP\s+IC|COB|LFPS))\s*$",
    re.IGNORECASE,
)
_CONTRACT_PATTERN = re.compile(
    r"(?im)^\s*CONTRACT\s+NO\.?\s*:?\s*(.+?)\s*$",
)
_UNITS = (
    (
        re.compile(r"\bNIA\s+13\s+ASDI-FS-CU-004-00\b", re.IGNORECASE),
        "NIA 13 ASDI-FS-CU-004-00",
    ),
    (re.compile(r"\bASDI\s+IMO\b", re.IGNORECASE), "ASDI IMO"),
    (re.compile(r"\bNIA\s+SDN\b", re.IGNORECASE), "NIA SDN"),
)
_CANONICAL_TITLES = {
    "REPORT_CHECK_ISSUED": "Report of Checks Issued",
    "REPORT_LIQUIDATION": "Report of Liquidation",
    "REPORT_ADA": "Report of Advice to Debit Account Issued",
    "EQUIPMENT_MONTHLY": "Equipment Monthly Report",
    "FUEL_TRIP_TICKET": "Report of Fuel Consumption and Driver's Trip Tickets",
}


@lru_cache(maxsize=1)
def get_ocr_client() -> GlmOcrClient:
    return create_ocr_client()


def get_raw_text(
    image_path: str | Path,
    client: GlmOcrClient | None = None,
) -> str:
    path = Path(image_path)
    ocr_client = client or get_ocr_client()
    image_bytes = preprocess_image(path)
    raw_text = ocr_client.infer(
        path,
        image_bytes,
        RAW_TEXT_PROMPT,
        output_format="text",
    ).strip()
    if not raw_text:
        raise ValueError("GLM-OCR returned no printed text for this cover.")
    return raw_text


def _parse_model_json(response_text: str) -> dict[str, Any]:
    try:
        parsed = json.loads(response_text)
    except json.JSONDecodeError:
        start = response_text.find("{")
        end = response_text.rfind("}")
        if start < 0 or end <= start:
            raise ValueError("GLM-OCR did not return a JSON object.")
        try:
            parsed = json.loads(response_text[start : end + 1])
        except json.JSONDecodeError as exc:
            raise ValueError("GLM-OCR returned malformed JSON.") from exc

    if not isinstance(parsed, dict):
        raise ValueError("GLM-OCR returned a JSON value instead of an object.")
    return parsed


def _volume_info(
    model_value: str,
    source_text: str,
    document_type: str,
) -> tuple[str, str | None]:
    combined_text = f"{model_value}\n{source_text}"
    ordered_parts: list[str] = []
    bnd_match = _BND_PATTERN.search(combined_text)
    bnd_id = f"BND-{bnd_match.group(1)}" if bnd_match else None

    file_match = _FILE_PATTERN.search(combined_text)
    if file_match:
        file_value = file_match.group(1).strip(" :|")
        if file_value:
            ordered_parts.append(f"FILE: {file_value}")
    if bnd_id:
        ordered_parts.append(bnd_id)

    if document_type == "REPORT_CHECK_ISSUED":
        check_match = _CHECK_RANGE_PATTERN.search(combined_text)
        if check_match:
            check_range = re.sub(r"\s+", "", check_match.group(1))
            ordered_parts.append(f"CHECK #{check_range}")

    upper_text = combined_text.upper()
    if "COA COPY" in upper_text:
        ordered_parts.append("COA COPY")
    if re.search(r"\bORIGINAL\b", upper_text):
        ordered_parts.append("ORIGINAL")

    for existing_part in model_value.split("|"):
        part = existing_part.strip()
        if part and part.casefold() not in {value.casefold() for value in ordered_parts}:
            ordered_parts.append(part)

    return " | ".join(ordered_parts), bnd_id


def _apply_transcription_facts(
    extracted: dict[str, str],
    raw_text: str,
    document_type: str,
) -> None:
    date_values: list[str] = []
    for match in _DATE_PATTERN.finditer(raw_text):
        month = match.group("month").title()
        start = match.group("start")
        end = match.group("end")
        year = match.group("year")
        if start and not 1 <= int(start) <= 31:
            continue
        if end and (not 1 <= int(end) <= 31 or int(start or 0) > int(end)):
            continue
        if start and end:
            value = f"{month} {int(start)}-{int(end)}, {year}"
        elif start:
            value = f"{month} {int(start)}, {year}"
        else:
            value = f"{month}, {year}"
        if value not in date_values:
            date_values.append(value)
    if len(date_values) == 1:
        extracted["dateCoverage"] = date_values[0]

    fund_match = _FUND_PATTERN.search(raw_text) or _STANDALONE_SERIES_PATTERN.search(raw_text)
    if fund_match:
        extracted["seriesCode"] = re.sub(r"\s+", " ", fund_match.group(1)).upper()
    elif document_type == "CONSTRUCTION_PROJECT":
        contract_match = _CONTRACT_PATTERN.search(raw_text)
        if contract_match:
            extracted["seriesCode"] = contract_match.group(1).strip()

    for pattern, unit_code in _UNITS:
        if pattern.search(raw_text):
            extracted["unitCode"] = unit_code
            break

    canonical_title = _CANONICAL_TITLES.get(document_type)
    if canonical_title:
        extracted["title"] = canonical_title


def process_document(
    image_path: str | Path,
    client: GlmOcrClient | None = None,
) -> dict[str, str]:
    path = Path(image_path)
    ocr_client = client or get_ocr_client()
    raw_text = get_raw_text(path, ocr_client)
    document_type, classifier_score = classify_document_type(raw_text)
    prompt = (
        f"{PROMPTS_BY_TYPE.get(document_type, PROMPTS_BY_TYPE['UNKNOWN'])}"
        f"\n\nFIRST-STAGE RAW TRANSCRIPTION:\n{raw_text}"
    )
    image_bytes = preprocess_image(path)
    model_text = ocr_client.infer(
        path,
        image_bytes,
        prompt,
        output_format="json",
        schema=TARGET_JSON_SCHEMA,
    )
    extracted = _parse_model_json(model_text)

    field_names = list(DocumentResult.model_fields)
    missing_fields = [
        field for field in field_names if not isinstance(extracted.get(field), str)
    ]
    normalized = {
        field: extracted.get(field, "") if isinstance(extracted.get(field), str) else ""
        for field in field_names
    }

    recognized_type = document_type in DOCUMENT_TYPES
    if recognized_type:
        normalized["suggestedCategoryPrefix"] = document_type
    else:
        normalized["suggestedCategoryPrefix"] = ""

    normalized["rawCoverText"] = raw_text
    _apply_transcription_facts(normalized, raw_text, document_type)
    normalized["volumeInfo"], bnd_id = _volume_info(
        normalized["volumeInfo"],
        f"{raw_text}\n{normalized['rawCoverText']}",
        document_type,
    )

    title_present = bool(normalized["title"].strip())
    date_present = bool(normalized["dateCoverage"].strip())
    required_fields_present = (
        recognized_type
        and bnd_id is not None
        and title_present
        and date_present
        and not missing_fields
    )
    confidence = "medium" if required_fields_present else "low"

    confidence_facts = [
        f"Document type {document_type} rule/margin score: {classifier_score:.2f} (not calibrated).",
        f"{bnd_id} found in volume details." if bnd_id else "No BND-XXXX sticker ID was found.",
        "Field-level confidence is not calibrated against a blind validation set; verify before indexing.",
    ]
    if not date_present:
        confidence_facts.append("No date coverage was extracted.")
    if missing_fields:
        confidence_facts.append(
            "OCR response omitted or returned non-string values for: "
            + ", ".join(missing_fields)
            + "."
        )
        if confidence == "high":
            confidence = "medium"
    if not title_present:
        confidence_facts.append("The title could not be extracted.")
        confidence = "low"

    normalized["confidence"] = confidence
    normalized["confidenceReason"] = " ".join(confidence_facts)
    try:
        result = DocumentResult.model_validate(normalized)
    except ValidationError as exc:
        raise ValueError(f"Extracted fields do not match the output schema: {exc}") from exc
    return result.model_dump()
