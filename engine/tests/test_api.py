"""HTTP contract tests.

These run the real FastAPI app with ``ENGINE_FAKE=1``, which is the same switch
used for local development on a machine without Paddle. The point is that the
Node layer's expectations are pinned here: status codes, the refusal cases, and
the fact that a recognised cover comes back as a complete payload.
"""
from __future__ import annotations

import io
import json

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from engine import pipeline
from engine.app import app

FAKE_ROWS = [
    {"text": "REPORT OF CHECK ISSUED", "score": 0.96},
    {"text": "NATIONAL IRRIGATION ADMINISTRATION", "score": 0.95},
    {"text": "ASDI IMO", "score": 0.94},
    {"text": "FUND 501 COB", "score": 0.93},
    {"text": "CHECK #1318693-1318742", "score": 0.92},
    {"text": "JUNE 1-15, 2026", "score": 0.94},
    {"text": "BND-0022", "score": 0.93},
    {"text": "FILE 2", "score": 0.92},
]


@pytest.fixture()
def client(tmp_path, monkeypatch):
    rows = tmp_path / "rows.json"
    rows.write_text(json.dumps(FAKE_ROWS), encoding="utf-8")
    monkeypatch.setenv("ENGINE_FAKE", "1")
    monkeypatch.setenv("ENGINE_FAKE_ROWS", str(rows))
    pipeline.get_engine.cache_clear()
    with TestClient(app) as test_client:
        yield test_client
    pipeline.get_engine.cache_clear()


def cover() -> bytes:
    buffer = io.BytesIO()
    Image.new("RGB", (600, 900), "white").save(buffer, format="JPEG")
    return buffer.getvalue()


def test_health_reports_the_engine_not_a_provider(client):
    body = client.get("/health").json()

    assert body["status"] == "ok"
    assert body["service"] == "docclassifier-engine"
    assert body["engine"]["name"] == "fake"
    assert body["engine"]["device"] == "none"
    assert body["maxDimension"] >= 640


def test_warmup_loads_and_times_the_engine(client):
    body = client.post("/warmup").json()

    assert body["loaded"] is True
    assert isinstance(body["ms"], int)
    assert body["engine"]["name"] == "fake"


def test_process_returns_a_complete_result(client):
    response = client.post(
        "/process",
        files={"file": ("cover.jpg", cover(), "image/jpeg")},
    )

    assert response.status_code == 200
    body = response.json()
    assert body["documentType"] == "REPORT_CHECK_ISSUED"
    assert body["unitCode"] == "ASDI IMO"
    assert body["seriesCode"] == "501 COB"
    assert body["volumeInfo"].startswith("FILE: 2")
    assert body["engine"]["name"] == "fake"
    assert body["lines"], "the boxes travel with the payload"
    assert "reviewReasons" in body


def test_process_accepts_document_schemas(client):
    schema = {
        "documentType": "REPORT_CHECK_ISSUED",
        "schemaVersion": 4,
        "fields": [{"key": "rci_fund", "label": "Fund", "required": False, "type": "text"}],
    }
    response = client.post(
        "/process",
        files={"file": ("cover.jpg", cover(), "image/jpeg")},
        data={"schemas_json": json.dumps([schema])},
    )

    assert response.status_code == 200
    body = response.json()
    assert body["schemaVersion"] == 4
    assert body["metadata"] == {"rci_fund": ""}


def test_process_refuses_a_document_that_is_not_an_image(client):
    response = client.post(
        "/process",
        files={"file": ("notes.txt", b"hello", "text/plain")},
    )

    assert response.status_code == 415


def test_process_reports_undecodable_bytes_as_unprocessable(client):
    response = client.post(
        "/process",
        files={"file": ("cover.jpg", b"not an image", "image/jpeg")},
    )

    assert response.status_code == 422


def test_process_rejects_malformed_schema_json(client):
    response = client.post(
        "/process",
        files={"file": ("cover.jpg", cover(), "image/jpeg")},
        data={"schemas_json": "{not json"},
    )

    assert response.status_code == 422
