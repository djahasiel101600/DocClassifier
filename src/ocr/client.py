from __future__ import annotations

import base64
import json
import math
import os
import re
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any, Protocol

MOCK_SAMPLE_TEXTS = {
    "document_sample_1.jpg": (
        "REPORT OF FUEL CONSUMPTION AND DRIVER'S TRIP TICKETS\n"
        "FOR THE MONTH OF AUGUST, 2026\nFILE: COA"
    ),
    "document_sample_4.jpg": (
        "FP ALONTO CONSTRUCTION\nPROJECT NAME: SAN JOSE CIS\n"
        "CONTRACT NO: CALAMITY REPAIR-SAN JOSE CIS-2023-DI-ASDI-IMO\n"
        "BND-0004\nCONSTRUCTION PROJECT FILE"
    ),
    "document_sample_5.jpg": "EQUIPMENT MONTHLY REPORT FOR THE PERIOD OF AUGUST, 2026",
    "document_sample_6.jpg": (
        "FUND: 501 CARP IC\nORIGINAL COA\nREPORT OF LIQUIDATION\n"
        "NIA SDN, SURIGAO DEL NORTE\nSEPTEMBER 1-30, 2026\n"
        "BND-0015\nREPORT_LIQUIDATION"
    ),
    "document_sample_7.jpg": (
        "ASDI IMO FUND 501 COB\nREPORT OF CHECK ISSUED\n"
        "CHECK #1318693-1318742\nJUNE 1-15, 2026\nFILE 2\n"
        "BND-0022\nREPORT_CHECK_ISSUED\nCOA COPY ORIGINAL"
    ),
    "document_sample_8.jpg": (
        "ASDI IMO FUND 501 COB\nREPORT OF CHECK ISSUED\n"
        "CHECK #1319010-1319062\nSEPTEMBER 1-15, 2026\nFILE 2\n"
        "BND-0022\nREPORT_CHECK_ISSUED\nCOA COPY ORIGINAL"
    ),
}


class GlmOcrClient(Protocol):
    def infer(
        self,
        image_path: Path,
        image_bytes: bytes,
        prompt: str,
        output_format: str,
        schema: dict[str, Any] | None = None,
    ) -> str: ...


class OllamaGlmOcrClient:
    def __init__(self) -> None:
        self.base_url = os.getenv("OLLAMA_BASE_URL", "https://ollama.jdp-homelab.space").rstrip("/")
        self.model = os.getenv("OLLAMA_MODEL", "glm-ocr:q8_0")
        self.access_client_id = os.getenv("OLLAMA_CF_ACCESS_CLIENT_ID", "").strip()
        self.access_client_secret = os.getenv("OLLAMA_CF_ACCESS_CLIENT_SECRET", "").strip()
        if bool(self.access_client_id) != bool(self.access_client_secret):
            raise ValueError(
                "OLLAMA_CF_ACCESS_CLIENT_ID and "
                "OLLAMA_CF_ACCESS_CLIENT_SECRET must be set together."
            )
        try:
            self.timeout_seconds = float(os.getenv("GLM_OCR_TIMEOUT_SECONDS", "600"))
        except ValueError as exc:
            raise ValueError("GLM_OCR_TIMEOUT_SECONDS must be numeric.") from exc
        if not math.isfinite(self.timeout_seconds) or self.timeout_seconds <= 0:
            raise ValueError("GLM_OCR_TIMEOUT_SECONDS must be greater than zero.")

    def infer(
        self,
        image_path: Path,
        image_bytes: bytes,
        prompt: str,
        output_format: str,
        schema: dict[str, Any] | None = None,
    ) -> str:
        del image_path
        payload: dict[str, Any] = {
            "model": self.model,
            "messages": [
                {
                    "role": "user",
                    "content": prompt,
                    "images": [base64.b64encode(image_bytes).decode("ascii")],
                }
            ],
            "stream": False,
            "options": {"temperature": 0, "num_predict": 500},
        }
        if output_format == "json":
            payload["format"] = schema or "json"

        headers = {"Content-Type": "application/json"}
        if self.access_client_id:
            headers["CF-Access-Client-Id"] = self.access_client_id
            headers["CF-Access-Client-Secret"] = self.access_client_secret

        request = urllib.request.Request(
            f"{self.base_url}/api/chat",
            data=json.dumps(payload).encode("utf-8"),
            headers=headers,
            method="POST",
        )
        try:
            with urllib.request.urlopen(request, timeout=self.timeout_seconds) as response:
                body = json.loads(response.read().decode("utf-8"))
        except urllib.error.HTTPError as exc:
            detail = exc.read().decode("utf-8", errors="replace")
            raise RuntimeError(f"Ollama returned HTTP {exc.code}: {detail}") from exc
        except (urllib.error.URLError, TimeoutError) as exc:
            raise RuntimeError(f"Unable to get a response from Ollama: {exc}") from exc

        if not isinstance(body, dict):
            raise RuntimeError("Ollama returned an invalid response object.")
        message = body.get("message")
        content = message.get("content") if isinstance(message, dict) else None
        if not isinstance(content, str) or not content.strip():
            raise RuntimeError("Ollama returned an empty OCR response.")
        return content.strip()


class OpenRouterGlmOcrClient:
    def __init__(self) -> None:
        self.api_key = os.getenv("OPENROUTER_API_KEY", "").strip()
        if not self.api_key:
            raise ValueError("OPENROUTER_API_KEY is required when OCR_PROVIDER=openrouter.")
        self.model = os.getenv("OPENROUTER_MODEL", "openrouter/free")
        try:
            self.timeout_seconds = float(os.getenv("OPENROUTER_REQUEST_TIMEOUT_SECONDS", "60"))
        except ValueError as exc:
            raise ValueError("OPENROUTER_REQUEST_TIMEOUT_SECONDS must be numeric.") from exc
        if not math.isfinite(self.timeout_seconds) or self.timeout_seconds <= 0:
            raise ValueError("OPENROUTER_REQUEST_TIMEOUT_SECONDS must be greater than zero.")

    def infer(
        self,
        image_path: Path,
        image_bytes: bytes,
        prompt: str,
        output_format: str,
        schema: dict[str, Any] | None = None,
    ) -> str:
        del image_path
        message: dict[str, Any] = {
            "role": "user",
            "content": [
                {"type": "text", "text": prompt},
                {
                    "type": "image_url",
                    "image_url": {
                        "url": (
                            "data:image/jpeg;base64,"
                            f"{base64.b64encode(image_bytes).decode('ascii')}"
                        ),
                        "detail": "auto",
                    },
                },
            ],
        }
        payload: dict[str, Any] = {
            "model": self.model,
            "messages": [message],
            "temperature": 0,
            "max_tokens": 500,
            "provider": {"require_parameters": True},
        }
        if output_format == "json":
            payload["response_format"] = {
                "type": "json_schema",
                "json_schema": {
                    "name": "nia_cover_metadata",
                    "strict": True,
                    "schema": schema or {"type": "object"},
                },
            }

        request = urllib.request.Request(
            "https://openrouter.ai/api/v1/chat/completions",
            data=json.dumps(payload).encode("utf-8"),
            headers={
                "Authorization": f"Bearer {self.api_key}",
                "Content-Type": "application/json",
            },
            method="POST",
        )
        try:
            with urllib.request.urlopen(request, timeout=self.timeout_seconds) as response:
                body = json.loads(response.read().decode("utf-8"))
        except urllib.error.HTTPError as exc:
            detail = exc.read().decode("utf-8", errors="replace")
            raise RuntimeError(f"OpenRouter returned HTTP {exc.code}: {detail}") from exc
        except (urllib.error.URLError, TimeoutError) as exc:
            raise RuntimeError(f"Unable to get a response from OpenRouter: {exc}") from exc
        except json.JSONDecodeError as exc:
            raise RuntimeError("OpenRouter returned a non-JSON response.") from exc

        if not isinstance(body, dict):
            raise RuntimeError("OpenRouter returned an invalid response object.")
        choices = body.get("choices")
        first_choice = choices[0] if isinstance(choices, list) and choices else None
        message = (
            first_choice.get("message")
            if isinstance(first_choice, dict)
            else None
        )
        content = message.get("content") if isinstance(message, dict) else None
        if not isinstance(content, str) or not content.strip():
            raise RuntimeError("OpenRouter returned an empty OCR response.")
        return content.strip()


class MockGlmOcrClient:
    """Deterministic local mock using sibling .txt files or named sample fixtures."""

    def infer(
        self,
        image_path: Path,
        image_bytes: bytes,
        prompt: str,
        output_format: str,
        schema: dict[str, Any] | None = None,
    ) -> str:
        del image_bytes, schema
        if output_format == "text":
            sidecar = image_path.with_suffix(".txt")
            raw_text = (
                sidecar.read_text(encoding="utf-8")
                if sidecar.is_file()
                else os.getenv("MOCK_OCR_TEXT", "").strip()
                or MOCK_SAMPLE_TEXTS.get(image_path.name, "")
            )
            if not raw_text:
                raise ValueError(
                    f"No mock transcript fixture for {image_path.name}. "
                    "Add a sibling .txt file or set MOCK_OCR_TEXT."
                )
            return raw_text

        document_type = prompt.splitlines()[0].removeprefix("Document type: ").strip()
        raw_text = prompt.partition("FIRST-STAGE RAW TRANSCRIPTION:\n")[2].strip()
        fields = _mock_fields(document_type, raw_text)
        return json.dumps(fields)


def _mock_fields(document_type: str, raw_text: str) -> dict[str, str]:
    title_by_type = {
        "REPORT_CHECK_ISSUED": "Report of Checks Issued",
        "REPORT_LIQUIDATION": "Report of Liquidation",
        "REPORT_ADA": "Report of Advice to Debit Account Issued",
        "EQUIPMENT_MONTHLY": "Equipment Monthly Report",
        "FUEL_TRIP_TICKET": "Report of Fuel Consumption and Driver's Trip Tickets",
        "CONSTRUCTION_PROJECT": "Construction Project File",
        "UNKNOWN": "Unclassified Folder Cover",
    }
    upper_text = raw_text.upper()
    unit_code = "ASDI IMO" if "ASDI IMO" in upper_text else ""
    fund_match = re.search(r"\bFUND\s*:?\s*([0-9]{3}\s+[A-Z][A-Z0-9 ]*)", upper_text)
    date_match = re.search(
        r"\b(?:JANUARY|FEBRUARY|MARCH|APRIL|MAY|JUNE|JULY|AUGUST|"
        r"SEPTEMBER|OCTOBER|NOVEMBER|DECEMBER)\b[^\r\n,]*,?\s+202[0-9]\b",
        upper_text,
    )
    return {
        "title": title_by_type.get(document_type, "Document Cover"),
        "unitCode": unit_code,
        "seriesCode": fund_match.group(1).strip() if fund_match else "",
        "dateCoverage": date_match.group(0).strip() if date_match else "",
        "volumeInfo": "",
        "suggestedCategoryPrefix": "" if document_type == "UNKNOWN" else document_type,
        "rawCoverText": raw_text,
        "confidence": "medium",
        "confidenceReason": "Mock OCR mode; verify extracted fields before use.",
    }


def create_ocr_client() -> GlmOcrClient:
    if os.getenv("GLM_OCR_MOCK", "").strip().lower() in {"1", "true", "yes", "on"}:
        return MockGlmOcrClient()
    provider = os.getenv("OCR_PROVIDER", "ollama").strip().lower()
    if provider == "ollama":
        return OllamaGlmOcrClient()
    if provider == "openrouter":
        return OpenRouterGlmOcrClient()
    raise ValueError('OCR_PROVIDER must be either "openrouter" or "ollama".')
