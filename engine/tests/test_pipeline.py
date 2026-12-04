"""Behavioural tests for the deterministic extraction engine.

Every test runs against a plain LineSet, so the suite needs no Paddle install,
no model download and no network. The cover texts are the ones the previous
pipeline was measured on, which makes the assertions a regression record of the
accuracy work rather than invented cases.
"""
from __future__ import annotations

import pytest

from engine.classify import _gate as classify_gate
from engine.confidence import assess
from engine.extract import FIELD_NAMES, label_adjacent_value, read_fields
from engine.lineset import LineSet
from engine.normalize import fold_digits, respace_token, respace_value
from engine.paddle_engine import EngineInfo, FakeEngine
from engine.pipeline import build_result, process_image

ENGINE = EngineInfo(name="fake", version="0", models=("fixture",), device="none")

CONSTRUCTION_COVER = [
    "FP",
    "ALONTQ",
    "CONSTRUCTION SERVICES",
    "Project Name",
    ":SANJOSECIS",
    "Contract No.",
    ":CALAMITYREPAIR-SANJOSECIS-2023-DI-ASDI-IMO",
    "Project Description",
    ": Repair of Canalization",
    "Contractor",
    ":FPALONTOCONSTRUCTIONSERVICES",
    "BND-0004",
    "bhyekyshu2",
    "PRE-PRINTED STICKER",
]

CHECK_COVER = [
    "Republicofthe Philippines",
    "NATIONALIRRIGATIONADMINISTRATION",
    "OFFICEOFTHEPRESIDENT",
    "CARAGAREGIONALOFFICE",
    "COA COPY",
    "ORIGINAL",
    "ASDIIMO",
    "FUND501COB",
    "REPORTOFCHECK",
    "ISSUED",
    "CHECK#1318693-1318742",
    "JUNE 1-15, 2026",
    "BND-0022",
    "FILE 2",
    "PRE-PRINTEDSTICKER",
]


def rows(texts: list[str], score: float = 0.92) -> list[tuple[str, float, tuple[int, int, int, int]]]:
    return [
        (text, score, (60, 40 + index * 40, 60 + 12 * len(text), 70 + index * 40))
        for index, text in enumerate(texts)
    ]


def read(texts: list[str], score: float = 0.92, rotation: float = 0.0) -> dict:
    lineset = LineSet.from_rows(rows(texts, score), width=1200, height=1600, page_rotation=rotation)
    return build_result(lineset, engine_info=ENGINE)


# -- extraction -------------------------------------------------------------


def test_construction_cover_recovers_lost_word_spacing():
    result = read(CONSTRUCTION_COVER)

    assert result["documentType"] == "CONSTRUCTION_PROJECT"
    # The defect this engine was built to close: PP-OCR returns the project name
    # as one capital run, and the lexicon puts the gaps back.
    assert result["title"] == "SAN JOSE CIS"
    assert result["seriesCode"] == "CALAMITY REPAIR-SAN JOSE CIS-2023-DI-ASDI-IMO"
    assert result["unitCode"] == "ASDI IMO"
    assert result["volumeInfo"] == "BND-0004"
    assert not any(reason.startswith("spacing_uncertain") for reason in result["reviewReasons"])


def test_check_issued_cover_reads_every_filed_field():
    result = read(CHECK_COVER)

    assert result["documentType"] == "REPORT_CHECK_ISSUED"
    assert result["title"] == "Report of Check Issued"
    assert result["unitCode"] == "ASDI IMO"
    assert result["seriesCode"] == "501 COB"
    assert result["dateCoverage"] == "June 1-15, 2026"
    assert result["volumeInfo"] == (
        "FILE: 2 | BND-0022 | CHECK #1318693-1318742 | COA COPY | ORIGINAL"
    )
    assert result["confidence"] == "medium"


def test_day_range_survives_a_lost_hyphen_and_comma():
    # "JANUARY16-31,2026" is read as one run of digits when the reader drops the
    # separators. Both day numbers are still there and in order.
    result = read(
        [
            "1963",
            "NIA 13 ASDI-FS-CU-004-00",
            "COA ORIGINAL FILE",
            "501COB",
            "REPORT OF ADVICE TO DEBIT ACCOUNTISSUED",
            "JANUARY16312026",
            "BND-0018",
        ]
    )

    assert result["dateCoverage"] == "January 16-31, 2026"


def test_a_fused_day_run_is_ignored_when_it_is_not_a_plausible_range():
    # No split of 2641 into two calendar days is ordered, so nothing is claimed.
    result = read(["REPORT OF LIQUIDATION", "JANUARY26412026"])

    assert result["dateCoverage"] == ""


def test_a_zero_read_as_letter_o_keeps_the_day_range_and_the_fund():
    # "SEPTEMBER 1-30,2026" arrives with its trailing zero printed as an O, and
    # the fund stamp reads "5O1 CARPIC" for the same reason.
    result = read(
        [
            "FUND:5O1 CARPIC",
            "ORIGINAL",
            "REPORT OF LIQUIDATION",
            "NIA SDN, SURIGAO DEL NORTE",
            "SEPTEMBER 1-3O,2O26",
        ]
    )

    assert result["dateCoverage"] == "September 1-30, 2026"
    assert result["seriesCode"] == "501 CARP IC"


def test_a_zero_printed_for_the_o_in_cob_still_names_the_fund():
    result = read(["FUND 501 C0B", "REPORT OF CHECK", "ISSUED", "JUNE 1-15, 2026"])

    assert result["seriesCode"] == "501 COB"


def test_a_volume_stamped_original_alone_asks_for_the_coa_mark():
    # The lost-stamp case: the COA mark on the cover was too small for the reader,
    # so the value still looked complete. It must reach the clerk as a review.
    result = read(
        ["REPORT OF LIQUIDATION", "NIA SDN", "ORIGINAL", "SEPTEMBER 1-30, 2026"]
    )

    assert result["volumeInfo"] == "ORIGINAL"
    assert "volume_stamp_incomplete:COA" in result["reviewReasons"]


def test_a_volume_with_both_stamps_raises_nothing():
    result = read(CHECK_COVER)

    assert not any(reason.startswith("volume_stamp_incomplete") for reason in result["reviewReasons"])


def test_the_file_indicator_is_not_read_as_a_coa_stamp():
    # Fuel and trip-ticket covers file under FILE: COA, which is the binder's
    # file -- not a stamp on the cover.
    result = read(["REPORT OF FUEL CONSUMPTION", "FILE: COA", "AUGUST, 2026"])

    assert result["volumeInfo"] == "FILE: COA"
    assert not any(reason.startswith("volume_stamp_incomplete") for reason in result["reviewReasons"])


def test_blank_page_is_a_low_confidence_result_not_an_error():
    result = read([])

    assert result["confidence"] == "low"
    assert result["reviewReasons"] == ["blank_cover"]
    assert result["documentType"] == "UNKNOWN"
    assert all(result[name] == "" for name in FIELD_NAMES)


def test_unknown_cover_asks_for_review_instead_of_guessing():
    result = read(["HANDWRITTEN NOTE", "SEE ATTACHED", "FOR REFERENCE ONLY"])

    assert result["documentType"] == "UNKNOWN"
    assert result["suggestedCategoryPrefix"] == ""
    assert "unknown_type" in result["reviewReasons"]
    assert "field_missing:title" in result["reviewReasons"]


# -- the classifier fallback gate -------------------------------------------


def test_classifier_abstains_rather_than_filing_an_unknown_layout():
    # Scores measured from a model trained on the 36-cover corpus reading a page
    # that belongs to none of its classes: every one-vs-rest score is negative
    # and the runner-up is level with the winner.
    assert classify_gate(
        [(-0.338, "REPORT_CHECK_ISSUED"), (-0.344, "CONSTRUCTION_PROJECT")]
    ) is None
    assert classify_gate(
        [(-0.298, "CONSTRUCTION_PROJECT"), (-0.347, "REPORT_CHECK_ISSUED")]
    ) is None


def test_classifier_abstains_when_the_runner_up_is_just_as_plausible():
    # Over the decision boundary, but a 0.15 margin is inside the range that
    # unrecognised pages produce, so it is not a call the engine can defend.
    assert classify_gate([(0.2, "REPORT_ADA"), (0.05, "REPORT_LIQUIDATION")]) is None


def test_classifier_answers_a_cover_it_was_actually_taught():
    label, confidence = classify_gate(
        [(0.941, "REPORT_CHECK_ISSUED"), (-0.884, "CONSTRUCTION_PROJECT")]
    )

    assert label == "REPORT_CHECK_ISSUED"
    # A margin-derived ordering score, deliberately not shown as a percentage.
    assert 0.5 < confidence < 0.95


def test_a_classifier_verdict_is_never_filed_silently():
    lineset = LineSet.from_rows(rows(CHECK_COVER))
    extraction = read_fields(lineset, "REPORT_CHECK_ISSUED")

    guessed = assess(extraction, lineset, "REPORT_CHECK_ISSUED", [], from_model=True)
    matched = assess(extraction, lineset, "REPORT_CHECK_ISSUED", [])

    assert "low_confidence:documentType" in guessed.reasons
    assert "low_confidence:documentType" not in matched.reasons


def test_faint_text_lowers_confidence_without_losing_the_values():
    result = read(CHECK_COVER, score=0.55)

    assert result["unitCode"] == "ASDI IMO"
    assert result["confidence"] == "low"
    assert any(reason.startswith("low_confidence") for reason in result["reviewReasons"])


def test_digit_fold_recovers_zeros_read_as_letters():
    assert fold_digits("FUND:5O1LFPS") == "FUND:501LFPS"
    assert fold_digits("FEBRUARY1-28,2O26") == "FEBRUARY1-28,2026"

    result = read(["ADVICE TO DEBIT ACCOUNT ISSUED", "FUND:5O1LFPS", "FEBRUARY1-28,2O26"])
    assert result["seriesCode"] == "501 LFPS"
    assert result["dateCoverage"] == "February 1-28, 2026"


def test_label_adjacency_reads_a_value_on_the_following_line():
    lineset = LineSet.from_rows(rows(["CONTRACT NO.", ":AB-12-2026", "PROJECT DESCRIPTION", ":SOMETHING"]))
    value, line_ids = label_adjacent_value(lineset, "CONTRACTNO")

    assert value == "AB-12-2026"
    assert line_ids == [1]


def test_missing_title_is_a_review_reason_on_a_recognised_type():
    result = read(["REPORT OF LIQUIDATION", "ASDI IMO", "BND-0009"])
    # The canonical title covers the type label, so nothing is missing here.
    assert result["title"] == "Report of Liquidation"
    assert "field_missing:title" not in result["reviewReasons"]


# -- response contract ------------------------------------------------------


def test_response_carries_the_agreed_keys_and_evidence():
    result = read(CONSTRUCTION_COVER)

    assert set(result) == {
        "title",
        "unitCode",
        "seriesCode",
        "dateCoverage",
        "volumeInfo",
        "suggestedCategoryPrefix",
        "matchedCategoryId",
        "rawCoverText",
        "confidence",
        "confidenceReason",
        "documentType",
        "typeConfidence",
        "schemaVersion",
        "metadata",
        "metadataSchema",
        "reviewReasons",
        "fieldEvidence",
        "fieldScores",
        "lines",
        "engine",
    }
    assert result["engine"]["name"] == "fake"
    assert 4 in result["fieldEvidence"]["title"]["lineIds"]
    assert result["lines"], "the recognised boxes travel with the result"


def test_line_payload_is_capped_for_large_pages():
    many = [f"LINE {index}" for index in range(120)]
    lineset = LineSet.from_rows(rows(many))
    result = build_result(lineset, engine_info=ENGINE)

    assert len(result["lines"]) == 80


def test_page_rotation_is_reported_with_the_result():
    result = read(CHECK_COVER, rotation=90.0)
    assert result["engine"]["pageRotation"] == 90.0


def test_matched_schema_attaches_version_and_empty_metadata():
    schema = {
        "documentType": "REPORT_CHECK_ISSUED",
        "schemaVersion": 4,
        "fields": [{"key": "rci_fund", "label": "Fund", "required": False, "type": "text"}],
    }
    lineset = LineSet.from_rows(rows(CHECK_COVER))
    result = build_result(lineset, document_schemas=[schema], engine_info=ENGINE)

    assert result["schemaVersion"] == 4
    assert result["metadata"] == {"rci_fund": ""}
    assert result["metadataSchema"] == schema["fields"]


# -- units used by the modules above ---------------------------------------


def test_respacing_is_only_certain_when_the_lexicon_segments_it():
    assert respace_token("SANJOSECIS") == ("SAN JOSE CIS", True)
    # Already one word: nothing to recover, and nothing to flag either.
    assert respace_token("ASDI") == ("ASDI", True)
    value, certain = respace_value("CALAMITYREPAIR-XQZVBKC-2023")
    assert certain is False
    assert value.startswith("CALAMITY REPAIR-")


def test_process_image_rejects_a_non_image():
    with pytest.raises(ValueError):
        process_image(b"not an image", engine=FakeEngine(rows=[]))


def test_assessment_never_exceeds_medium():
    lineset = LineSet.from_rows(rows(CHECK_COVER))
    extraction = read_fields(lineset, "REPORT_CHECK_ISSUED")
    assessment = assess(extraction, lineset, "REPORT_CHECK_ISSUED", [])

    assert assessment.confidence in {"low", "medium"}
