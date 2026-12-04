"""The learning loop: corrections become corpus rows and lexicon vocabulary.

There is no model in the runtime, so these two functions are the whole of the
feedback path. They are tested on temporary directories because the real ones
are the operator's data.
"""
from __future__ import annotations

import json

from engine.dataset import build_corpus, load_corrections, rebuild_lexicon

TRANSCRIPT = "ASDI IMO\nFUND 501 COB\nCHECK#1318693-1318742\nJUNE 1-15, 2026"


def correction(**overrides) -> str:
    record = {
        "createdAt": "2026-01-01T00:00:00.000Z",
        "binderId": 1,
        "engineRunId": 2,
        "documentType": "REPORT_CHECK_ISSUED",
        "field": "title",
        "engineValue": "REPORTOFCHECK",
        "correctedValue": "Report of Check Issued",
        "rawText": TRANSCRIPT,
        "operatorName": "Clerk",
        "exportedAt": None,
    }
    record.update(overrides)
    return json.dumps(record)


def test_corpus_merges_the_folder_corpus_with_corrections(tmp_path):
    folder = tmp_path / "EQUIPMENT_MONTHLY"
    folder.mkdir()
    (folder / "cover.txt").write_text(
        "EQUIPMENT MONTHLY REPORT CARAGA REGIONAL OFFICE ASDI IMO", encoding="utf-8"
    )
    (tmp_path / "corrections.jsonl").write_text(
        f"{correction()}\nnot json\n", encoding="utf-8"
    )

    corpus = build_corpus(tmp_path)

    assert corpus.per_class == {"EQUIPMENT_MONTHLY": 1, "REPORT_CHECK_ISSUED": 1}
    # Two lines were written; only one of them is a record.
    assert corpus.corrections == 1
    assert len(corpus.texts) == 2


def test_corrections_without_a_transcript_do_not_become_training_rows(tmp_path):
    (tmp_path / "corrections.jsonl").write_text(
        f"{correction(rawText='', field='volumeInfo')}\n", encoding="utf-8"
    )

    corpus = build_corpus(tmp_path)

    assert corpus.texts == []
    assert corpus.corrections == 1


def test_unknown_types_are_kept_out_of_the_classifier(tmp_path):
    (tmp_path / "corrections.jsonl").write_text(
        f"{correction(documentType='UNKNOWN')}\n", encoding="utf-8"
    )

    assert build_corpus(tmp_path).labels == []


def test_load_corrections_ignores_a_torn_line(tmp_path):
    (tmp_path / "corrections.jsonl").write_text(
        f"{correction()}\n{{\"field\": \"tit\n", encoding="utf-8"
    )

    records = load_corrections(tmp_path)

    assert len(records) == 1
    assert records[0]["field"] == "title"


def test_lexicon_rebuild_adds_the_words_a_clerk_typed(tmp_path):
    (tmp_path / "corrections.jsonl").write_text(
        f"{correction(correctedValue='Calamba Pumping Station')}\n", encoding="utf-8"
    )
    lexicon = tmp_path / "lexicon.json"
    lexicon.write_text(json.dumps({"words": ["ASDI"]}), encoding="utf-8")

    result = rebuild_lexicon(tmp_path, lexicon)

    assert "CALAMBA" in result["added"]
    assert "PUMPING" in result["added"]
    written = json.loads(lexicon.read_text(encoding="utf-8"))
    assert "CALAMBA" in written["words"]
    assert "ASDI" in written["words"], "existing vocabulary is preserved"
    assert written["words"] == sorted(written["words"])


def test_a_corrected_value_is_what_the_next_read_can_use(tmp_path):
    """The point of the lexicon: a run segments once the clerk's words are known.

    The real lexicon file is never written from a test: it is patched to a
    temporary one, which is also what keeps this honest about scope.
    """
    from engine import normalize

    original = normalize.LEXICON_PATH
    lexicon = tmp_path / "lexicon.json"
    lexicon.write_text(json.dumps({"words": ["TUBOD"]}), encoding="utf-8")
    (tmp_path / "corrections.jsonl").write_text(
        f"{correction(correctedValue='Barangay Tubod Crossing')}\n", encoding="utf-8"
    )

    normalize.LEXICON_PATH = lexicon
    normalize.load_lexicon.cache_clear()
    try:
        assert normalize.respace_token("BARANGAYTUBOD") == ("BARANGAYTUBOD", False)
        rebuild_lexicon(tmp_path, lexicon)
        assert normalize.respace_token("BARANGAYTUBOD") == ("BARANGAY TUBOD", True)
    finally:
        normalize.LEXICON_PATH = original
        normalize.load_lexicon.cache_clear()
