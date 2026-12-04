"""Isolation for the optional trained classifier.

``engine/models`` holds whatever the last ``POST /train`` produced, and on a
developer's machine that file is usually present. If the suite read it, the
answer to "does an unrecognised cover get filed?" would depend on whether
someone had trained earlier -- exactly the kind of order-dependent test that
passes here and fails on a clean runner.

So every test runs with the artifacts pointed at a path that cannot exist. The
gate that decides when a real artifact may speak is covered directly in
``test_pipeline``, which needs no artifact of its own.
"""
from __future__ import annotations

import pytest


@pytest.fixture(autouse=True)
def _no_trained_classifier(monkeypatch, tmp_path):
    from engine import classify

    absent = tmp_path / "not-trained"
    monkeypatch.setattr(classify, "_MODEL_PATH", absent / "classifier.pkl")
    monkeypatch.setattr(classify, "_VECTORIZER_PATH", absent / "vectorizer.pkl")
