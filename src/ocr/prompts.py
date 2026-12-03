from __future__ import annotations

RAW_TEXT_PROMPT = (
    "Transcribe all printed text on this folder cover top to bottom. "
    "Preserve visible wording, codes, dates, file indicators, copy labels, "
    "and BND-XXXX sticker IDs. Ignore handwritten red notes such as 'encoded'. "
    "Do not classify or summarize the document."
)

TARGET_JSON_SCHEMA = {
    "type": "object",
    "properties": {
        "title": {"type": "string"},
        "unitCode": {"type": "string"},
        "seriesCode": {"type": "string"},
        "dateCoverage": {"type": "string"},
        "volumeInfo": {"type": "string"},
        "suggestedCategoryPrefix": {"type": "string"},
        "rawCoverText": {"type": "string"},
        "confidence": {"type": "string", "enum": ["high", "medium", "low"]},
        "confidenceReason": {"type": "string"},
    },
    "required": [
        "title",
        "unitCode",
        "seriesCode",
        "dateCoverage",
        "volumeInfo",
        "suggestedCategoryPrefix",
        "rawCoverText",
        "confidence",
        "confidenceReason",
    ],
    "additionalProperties": False,
}

_COMMON_RULES = """
Return only valid JSON matching the supplied schema. All nine fields are required strings.
Do not add properties or Markdown. Never infer unreadable information. Ignore handwritten
red notes such as "encoded"; transcribe printed cover text only.

The printed sticker identifier is the literal pattern BND-XXXX (four digits), for example
BND-0022. Put that identifier in volumeInfo. Never treat the random lowercase/short code
printed beside or below a QR code as the sticker ID. Do not decode a QR code from memory.
When present, combine volume details in volumeInfo using " | " in this order:
FILE indicator, BND-XXXX, check range, copy type, then any other printed volume detail.
"""

PROMPTS_BY_TYPE = {
    "REPORT_CHECK_ISSUED": f"""Document type: REPORT_CHECK_ISSUED
This image is already classified as a Report of Checks Issued. Do not reclassify it.
Extract the printed report title, unitCode, fund/series identifier as seriesCode, reporting
period as dateCoverage, and check-number range(s) as part of volumeInfo. Preserve multiple
ranges and FILE/copy indicators. Do not turn check numbers into a series code.
{_COMMON_RULES}""",
    "REPORT_LIQUIDATION": f"""Document type: REPORT_LIQUIDATION
This image is already classified as a Report of Liquidation. Do not reclassify it.
Extract the printed title, office/unit as unitCode, fund/series identifier as seriesCode,
liquidation period as dateCoverage, and FILE, BND-XXXX, volume, and copy details as
volumeInfo. Do not confuse a check number with the title or reporting period.
{_COMMON_RULES}""",
    "REPORT_ADA": f"""Document type: REPORT_ADA
This image is already classified as a Report of Advice to Debit Account Issued. Do not
reclassify it. Extract the printed title, office/unit as unitCode, fund/series identifier
as seriesCode, issue/reporting period as dateCoverage, and printed file, BND-XXXX, advice
number, volume, and copy details as volumeInfo. Do not invent check ranges.
{_COMMON_RULES}""",
    "EQUIPMENT_MONTHLY": f"""Document type: EQUIPMENT_MONTHLY
This image is already classified as an Equipment Monthly Report. Do not reclassify it.
Extract the printed title, office/unit when visible, and the equipment reporting period
as dateCoverage. Leave seriesCode empty unless a series is explicitly printed. Include
FILE, BND-XXXX, month/report identifiers, and copy details in volumeInfo. Do not invent
check numbers.
{_COMMON_RULES}""",
    "FUEL_TRIP_TICKET": f"""Document type: FUEL_TRIP_TICKET
This image is already classified as a Fuel Consumption and Driver's Trip Tickets report.
Do not reclassify it. Extract the printed title, office/unit and series only when explicit,
the fuel-consumption period as dateCoverage, and FILE, BND-XXXX, trip/volume, and copy
details as volumeInfo. Do not invent check numbers.
{_COMMON_RULES}""",
    "CONSTRUCTION_PROJECT": f"""Document type: CONSTRUCTION_PROJECT
This image is already classified as a Construction Project File. Do not reclassify it.
Extract the printed project-file title, project/office unit as unitCode, contract or
project identifier as seriesCode when appropriate, project period as dateCoverage if
printed, and FILE, BND-XXXX, contract number, and volume details as volumeInfo. Do not
invent dates or report numbers.
{_COMMON_RULES}""",
    "UNKNOWN": f"""Document type: UNKNOWN
The classifier could not confidently match a known filing type. Do not guess or force a
category. Extract only clearly printed title, unit, series, dates, and volume details.
Leave unavailable fields empty and suggestedCategoryPrefix empty.
{_COMMON_RULES}""",
}
