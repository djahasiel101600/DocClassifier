from __future__ import annotations

import tempfile
import unittest
import io
import json
import os
from pathlib import Path
from unittest.mock import patch

from fastapi import UploadFile
from PIL import Image

from src.api.routes import health, process_upload
from src.classifier.rules import classify_document_type
from src.classifier.train import train_classifier
from src.ocr.client import MockGlmOcrClient, OllamaGlmOcrClient, OpenRouterGlmOcrClient
from src.ocr.pipeline import (
    _apply_transcription_facts,
    _volume_info,
    get_ocr_client,
    process_document,
)


class DocumentPipelineTests(unittest.TestCase):
    def test_rule_classifier_recognizes_all_six_document_types(self) -> None:
        cases = {
            "REPORT OF CHECKS ISSUED": "REPORT_CHECK_ISSUED",
            "REPORT OF LIQUIDATION": "REPORT_LIQUIDATION",
            "REPORT OF ADVICE TO DEBIT ACCOUNT ISSUED": "REPORT_ADA",
            "EQUIPMENT MONTHLY REPORT": "EQUIPMENT_MONTHLY",
            "FUEL CONSUMPTION AND DRIVER TRIP TICKETS": "FUEL_TRIP_TICKET",
            "FP ALONTO CONSTRUCTION PROJECT NAME": "CONSTRUCTION_PROJECT",
            "FABMIK CONSTRUCTION CONTRACT NO: EGPIP-2023": "CONSTRUCTION_PROJECT",
        }

        for raw_text, expected_type in cases.items():
            with self.subTest(raw_text=raw_text):
                actual_type, score = classify_document_type(raw_text)
                self.assertEqual(actual_type, expected_type)
                self.assertGreaterEqual(score, 0.85)

    def test_volume_info_keeps_bnd_id_and_ignores_random_qr_code(self) -> None:
        volume_info, bnd_id = _volume_info(
            "",
            "FILE 2\nBND-0022\nbhy0kyshu2\nCHECK #1318693-1318742\nCOA COPY ORIGINAL",
            "REPORT_CHECK_ISSUED",
        )

        self.assertEqual(bnd_id, "BND-0022")
        self.assertEqual(
            volume_info,
            "FILE: 2 | BND-0022 | CHECK #1318693-1318742 | COA COPY | ORIGINAL",
        )
        self.assertNotIn("bhy0kyshu2", volume_info)

    def test_transcribed_fund_unit_date_and_type_override_model_guesses(self) -> None:
        extracted = {
            "title": "Incorrect title",
            "unitCode": "Wrong unit",
            "seriesCode": "Wrong fund",
            "dateCoverage": "Wrong date",
        }
        _apply_transcription_facts(
            extracted,
            "NIA 13 ASDI-FS-CU-004-00\nFUND 501 CARP IC\n"
            "REPORT OF CHECK ISSUED\nJANUARY 1-31, 2026",
            "REPORT_CHECK_ISSUED",
        )

        self.assertEqual(extracted["title"], "Report of Checks Issued")
        self.assertEqual(extracted["unitCode"], "NIA 13 ASDI-FS-CU-004-00")
        self.assertEqual(extracted["seriesCode"], "501 CARP IC")
        self.assertEqual(extracted["dateCoverage"], "January 1-31, 2026")

    def test_mock_pipeline_returns_exact_schema_and_type_specific_fields(self) -> None:
        with tempfile.TemporaryDirectory() as temp_dir:
            image_path = Path(temp_dir) / "document_sample_7.jpg"
            Image.new("RGB", (80, 60), color="white").save(image_path)

            result = process_document(image_path, client=MockGlmOcrClient())

        self.assertEqual(
            set(result),
            {
                "title",
                "unitCode",
                "seriesCode",
                "dateCoverage",
                "volumeInfo",
                "suggestedCategoryPrefix",
                "rawCoverText",
                "confidence",
                "confidenceReason",
            },
        )
        self.assertEqual(result["suggestedCategoryPrefix"], "REPORT_CHECK_ISSUED")
        self.assertEqual(result["unitCode"], "ASDI IMO")
        self.assertIn("BND-0022", result["volumeInfo"])
        self.assertIn("CHECK #1318693-1318742", result["volumeInfo"])
        self.assertEqual(result["confidence"], "medium")
        self.assertIn("not calibrated", result["confidenceReason"])

    def test_mock_api_process_works_without_openrouter_credentials(self) -> None:
        image_buffer = io.BytesIO()
        Image.new("RGB", (80, 60), color="white").save(image_buffer, format="JPEG")
        upload = UploadFile(
            filename="document_sample_7.jpg",
            file=io.BytesIO(image_buffer.getvalue()),
        )
        try:
            with patch.dict(
                os.environ,
                {
                    "GLM_OCR_MOCK": "true",
                    "OCR_PROVIDER": "openrouter",
                    "OPENROUTER_API_KEY": "",
                },
            ):
                get_ocr_client.cache_clear()
                self.assertEqual(health()["provider"], "mock")
                self.assertEqual(health()["model"], "mock")
                result = process_upload(upload)
        finally:
            get_ocr_client.cache_clear()

        self.assertEqual(result["suggestedCategoryPrefix"], "REPORT_CHECK_ISSUED")
        self.assertEqual(result["confidence"], "medium")

    def test_training_reads_labeled_transcripts_and_saves_pickle_artifacts(self) -> None:
        with tempfile.TemporaryDirectory() as temp_dir:
            root = Path(temp_dir)
            dataset = root / "dataset"
            artifacts = root / "artifacts"
            for label, transcript in (
                ("REPORT_CHECK_ISSUED", "checks issued june 2026"),
                ("REPORT_LIQUIDATION", "report liquidation september 2026"),
            ):
                class_dir = dataset / label
                class_dir.mkdir(parents=True)
                image_path = class_dir / "sample.jpg"
                image_path.write_bytes(b"mock image")
                image_path.with_suffix(".txt").write_text(transcript, encoding="utf-8")

                validation_dir = dataset / "validation" / label
                validation_dir.mkdir(parents=True)
                validation_image = validation_dir / "validation.jpg"
                validation_image.write_bytes(b"mock image")
                validation_image.with_suffix(".txt").write_text(
                    transcript,
                    encoding="utf-8",
                )

            with (
                patch("src.classifier.train.ARTIFACT_DIR", artifacts),
                patch("src.classifier.rules.MODEL_ARTIFACT_DIR", artifacts),
            ):
                summary = train_classifier(dataset)
                predicted_type, score = classify_document_type(
                    "checks issuance ledger green card"
                )

            self.assertEqual(summary["images"], 2)
            self.assertEqual(summary["classes"], 2)
            self.assertEqual(summary["perClass"]["REPORT_CHECK_ISSUED"], 1)
            self.assertEqual(summary["validation"]["accuracy"], 1.0)
            self.assertEqual(summary["validation"]["macroF1"], 1.0)
            self.assertEqual(
                summary["validation"]["perClass"]["REPORT_CHECK_ISSUED"]["recall"],
                1.0,
            )
            self.assertTrue(
                any("REPORT_CHECK_ISSUED has 1 sample(s)" in warning
                    for warning in summary["warnings"])
            )
            self.assertTrue(
                any("missing supported classes" in warning
                    for warning in summary["warnings"])
            )
            self.assertTrue((artifacts / "vectorizer.pkl").is_file())
            self.assertTrue((artifacts / "model.pkl").is_file())
            self.assertEqual(predicted_type, "REPORT_CHECK_ISSUED")
            self.assertGreater(score, 0)

    def test_training_rejects_missing_image_transcript_pairs(self) -> None:
        with tempfile.TemporaryDirectory() as temp_dir:
            dataset = Path(temp_dir) / "dataset"
            for label in ("REPORT_CHECK_ISSUED", "REPORT_LIQUIDATION"):
                class_dir = dataset / label
                class_dir.mkdir(parents=True)
                (class_dir / "cover.jpg").write_bytes(b"mock image")

            with self.assertRaisesRegex(ValueError, "Missing transcript sidecar"):
                train_classifier(dataset)

    def test_mock_client_does_not_turn_missing_transcripts_into_training_text(self) -> None:
        with tempfile.TemporaryDirectory() as temp_dir:
            image_path = Path(temp_dir) / "unlabeled-cover.jpg"
            image_path.write_bytes(b"mock image")
            with patch.dict(os.environ, {"GLM_OCR_MOCK": "true", "MOCK_OCR_TEXT": ""}):
                with self.assertRaisesRegex(ValueError, "No mock transcript fixture"):
                    MockGlmOcrClient().infer(
                        image_path,
                        b"mock image",
                        "transcribe",
                        output_format="text",
                    )

    def test_openrouter_client_sends_image_and_reads_model_text(self) -> None:
        body = {
            "choices": [
                {"message": {"content": "Transcribed cover text"}}
            ]
        }
        with (
            patch.dict(
                os.environ,
                {
                    "OPENROUTER_API_KEY": "test-key",
                    "OPENROUTER_MODEL": "test/vision-model",
                },
            ),
            patch(
                "src.ocr.client.urllib.request.urlopen",
                return_value=io.BytesIO(json.dumps(body).encode("utf-8")),
            ) as urlopen,
        ):
            client = OpenRouterGlmOcrClient()
            result = client.infer(
                Path("cover.jpg"),
                b"image",
                "Transcribe printed cover text.",
                output_format="text",
            )

        request = urlopen.call_args.args[0]
        payload = json.loads(request.data.decode("utf-8"))
        self.assertEqual(result, "Transcribed cover text")
        self.assertEqual(payload["model"], "test/vision-model")
        self.assertEqual(
            payload["messages"][0]["content"][1]["image_url"]["url"],
            "data:image/jpeg;base64,aW1hZ2U=",
        )

    def test_ollama_client_sends_optional_cloudflare_access_headers(self) -> None:
        body = {"message": {"content": "Transcribed cover text"}}
        with (
            patch.dict(
                os.environ,
                {
                    "OLLAMA_BASE_URL": "https://ollama.example.test",
                    "OLLAMA_CF_ACCESS_CLIENT_ID": "test-client-id",
                    "OLLAMA_CF_ACCESS_CLIENT_SECRET": "test-client-secret",
                },
            ),
            patch(
                "src.ocr.client.urllib.request.urlopen",
                return_value=io.BytesIO(json.dumps(body).encode("utf-8")),
            ) as urlopen,
        ):
            client = OllamaGlmOcrClient()
            result = client.infer(
                Path("cover.jpg"),
                b"image",
                "Transcribe printed cover text.",
                output_format="text",
            )

        request = urlopen.call_args.args[0]
        headers = {key.lower(): value for key, value in request.header_items()}
        self.assertEqual(result, "Transcribed cover text")
        self.assertEqual(headers["cf-access-client-id"], "test-client-id")
        self.assertEqual(headers["cf-access-client-secret"], "test-client-secret")

    def test_ollama_client_omits_cloudflare_headers_when_unconfigured(self) -> None:
        body = {"message": {"content": "Transcribed cover text"}}
        with (
            patch.dict(
                os.environ,
                {
                    "OLLAMA_CF_ACCESS_CLIENT_ID": "",
                    "OLLAMA_CF_ACCESS_CLIENT_SECRET": "",
                },
            ),
            patch(
                "src.ocr.client.urllib.request.urlopen",
                return_value=io.BytesIO(json.dumps(body).encode("utf-8")),
            ) as urlopen,
        ):
            client = OllamaGlmOcrClient()
            client.infer(
                Path("cover.jpg"),
                b"image",
                "Transcribe printed cover text.",
                output_format="text",
            )

        headers = {
            key.lower(): value
            for key, value in urlopen.call_args.args[0].header_items()
        }
        self.assertNotIn("cf-access-client-id", headers)
        self.assertNotIn("cf-access-client-secret", headers)

    def test_ollama_client_rejects_partial_cloudflare_access_credentials(self) -> None:
        with patch.dict(
            os.environ,
            {
                "OLLAMA_CF_ACCESS_CLIENT_ID": "test-client-id",
                "OLLAMA_CF_ACCESS_CLIENT_SECRET": "",
            },
        ):
            with self.assertRaisesRegex(ValueError, "must be set together"):
                OllamaGlmOcrClient()


if __name__ == "__main__":
    unittest.main()
