"""Benchmark Ollama transcription/extraction latency and fidelity on the labeled dataset.

Usage (from the repo root, with the project venv):
    python tools/ocr_bench.py --suite transcribe
    python tools/ocr_bench.py --suite extract

Each run prints one JSON line so results can be diffed between models.
Ground truth is the verified UTF-8 transcript sidecar next to each image.
"""

from __future__ import annotations

import argparse
import base64
import json
import os
import sys
import time
import urllib.error
import urllib.request
from io import BytesIO
from pathlib import Path

from PIL import Image, ImageEnhance, ImageOps

REPO_ROOT = Path(__file__).resolve().parents[1]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from src.ocr.prompts import PROMPTS_BY_TYPE, RAW_TEXT_PROMPT  # noqa: E402

DEFAULT_BASE = os.getenv("OLLAMA_BASE_URL", "http://192.168.1.190:11434").rstrip("/")
DATASET_DIR = REPO_ROOT / "src" / "dataset"
DEFAULT_IMAGES = [
    "REPORT_CHECK_ISSUED/asdi-rci-001.jpg",
    "REPORT_ADA/sdn-radai-001.jpg",
    "CONSTRUCTION_PROJECT/proj-001.jpg",
]


def preprocess(image_path: Path, max_dim: int) -> bytes:
    with Image.open(image_path) as source:
        image = ImageOps.exif_transpose(source).convert("RGB")
    image.thumbnail((max_dim, max_dim), Image.Resampling.LANCZOS)
    image = ImageOps.autocontrast(image, cutoff=1)
    image = ImageEnhance.Contrast(image).enhance(1.15)
    buffer = BytesIO()
    image.save(buffer, format="JPEG", quality=92, optimize=True)
    return buffer.getvalue()


def ollama_chat(
    base_url: str,
    model: str,
    prompt: str,
    image_bytes: bytes | None = None,
    fmt: object | None = None,
    num_predict: int = 700,
    timeout: float = 1800,
    keep_alive: str = "10m",
    num_ctx: int | None = None,
) -> tuple[str, dict]:
    options: dict = {"temperature": 0, "num_predict": num_predict}
    if num_ctx:
        options["num_ctx"] = num_ctx
    payload: dict = {
        "model": model,
        "messages": [
            {
                "role": "user",
                "content": prompt,
                **({"images": [base64.b64encode(image_bytes).decode("ascii")]} if image_bytes else {}),
            }
        ],
        "stream": False,
        "keep_alive": keep_alive,
        "options": options,
    }
    if fmt is not None:
        payload["format"] = fmt
    request = urllib.request.Request(
        f"{base_url}/api/chat",
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            body = json.loads(response.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        raise RuntimeError(f"HTTP {exc.code}: {exc.read().decode('utf-8', 'replace')}") from exc
    content = (body.get("message") or {}).get("content")
    if not isinstance(content, str) or not content.strip():
        raise RuntimeError(f"empty response: {json.dumps(body)[:400]}")
    meta = {
        key: body.get(key)
        for key in ("total_duration", "load_duration", "prompt_eval_count", "eval_count")
    }
    return content.strip(), meta


def normalize(text: str) -> str:
    keep = []
    for char in text.upper():
        if char.isalnum() or char.isspace():
            keep.append(char)
        else:
            keep.append(" ")
    return " ".join("".join(keep).split())


def levenshtein(a: str, b: str) -> int:
    if len(a) < len(b):
        a, b = b, a
    previous = list(range(len(b) + 1))
    for i, ca in enumerate(a, start=1):
        current = [i]
        for j, cb in enumerate(b, start=1):
            current.append(min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + (ca != cb)))
        previous = current
    return previous[-1]


def cer(reference: str, hypothesis: str) -> float:
    ref = normalize(reference)
    hyp = normalize(hypothesis)
    if not ref:
        return 0.0 if not hyp else 1.0
    return levenshtein(ref, hyp) / max(1, len(ref))


def word_f1(reference: str, hypothesis: str) -> float:
    ref_tokens = normalize(reference).split()
    hyp_tokens = normalize(hypothesis).split()
    ref_set, hyp_set = set(ref_tokens), set(hyp_tokens)
    if not ref_set or not hyp_set:
        return 0.0
    shared = len(ref_set & hyp_set)
    precision = shared / len(hyp_set)
    recall = shared / len(ref_set)
    if precision + recall == 0:
        return 0.0
    return 2 * precision * recall / (precision + recall)


def emit(record: dict) -> None:
    print(json.dumps(record, ensure_ascii=False), flush=True)


def run_transcribe(args: argparse.Namespace) -> None:
    for model in args.models:
        for relative in args.images:
            image_path = DATASET_DIR / relative
            sidecar = image_path.with_suffix(".txt")
            if not sidecar.is_file():
                emit({"suite": "transcribe", "error": "missing sidecar", "image": relative})
                continue
            truth = sidecar.read_text(encoding="utf-8")
            payload = preprocess(image_path, args.max_dim)
            for attempt in range(args.repeat):
                started = time.perf_counter()
                try:
                    text, meta = ollama_chat(
                        args.base_url,
                        model,
                        RAW_TEXT_PROMPT,
                        payload,
                        timeout=args.timeout,
                        num_predict=args.num_predict,
                        num_ctx=args.num_ctx,
                    )
                except Exception as exc:  # noqa: BLE001 - benchmark should keep going
                    emit({"suite": "transcribe", "model": model, "image": relative, "error": str(exc)})
                    break
                emit(
                    {
                        "suite": "transcribe",
                        "model": model,
                        "image": relative,
                        "max_dim": args.max_dim,
                        "attempt": attempt,
                        "seconds": round(time.perf_counter() - started, 2),
                        "cer": round(cer(truth, text), 4),
                        "token_f1": round(word_f1(truth, text), 4),
                        "chars": len(text),
                        "duration_ns": meta.get("total_duration"),
                        "eval_count": meta.get("eval_count"),
                        "text": text[:600],
                    }
                )


def run_extract(args: argparse.Namespace) -> None:
    for model in args.models:
        for relative in args.images:
            image_path = DATASET_DIR / relative
            sidecar = image_path.with_suffix(".txt")
            if not sidecar.is_file():
                continue
            truth = sidecar.read_text(encoding="utf-8")
            document_type = relative.split("/")[0]
            prompt = (
                f"{PROMPTS_BY_TYPE.get(document_type, PROMPTS_BY_TYPE['UNKNOWN'])}"
                f"\n\nFIRST-STAGE RAW TRANSCRIPTION:\n{truth}"
            )
            schema = {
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
            }
            started = time.perf_counter()
            try:
                text, meta = ollama_chat(
                    args.base_url,
                    model,
                    prompt,
                    None,
                    fmt=schema,
                    timeout=args.timeout,
                    num_predict=args.num_predict,
                    num_ctx=args.num_ctx,
                )
            except Exception as exc:  # noqa: BLE001
                emit({"suite": "extract", "model": model, "image": relative, "error": str(exc)})
                continue
            emit(
                {
                    "suite": "extract",
                    "model": model,
                    "image": relative,
                    "seconds": round(time.perf_counter() - started, 2),
                    "eval_count": meta.get("eval_count"),
                    "raw": text[:800],
                }
            )


def run_pipeline(args: argparse.Namespace) -> None:
    """Run the real two-stage pipeline and report latency plus extracted fields."""
    from src.ocr.pipeline import process_document

    for relative in args.images:
        image_path = DATASET_DIR / relative
        if not image_path.is_file():
            emit({"suite": "pipeline", "error": "missing image", "image": relative})
            continue
        started = time.perf_counter()
        try:
            result = process_document(image_path)
        except Exception as exc:  # noqa: BLE001
            emit({"suite": "pipeline", "image": relative, "error": str(exc)})
            continue
        emit(
            {
                "suite": "pipeline",
                "image": relative,
                "model": args.models[0],
                "seconds": round(time.perf_counter() - started, 2),
                "output": result,
            }
        )


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--base-url", default=DEFAULT_BASE)
    parser.add_argument("--suite", choices=["transcribe", "extract", "pipeline"], default="transcribe")
    parser.add_argument("--models", nargs="+", default=["glm-ocr:q8_0"])
    parser.add_argument("--images", nargs="+", default=DEFAULT_IMAGES)
    parser.add_argument("--max-dim", type=int, default=1600)
    parser.add_argument("--repeat", type=int, default=1)
    parser.add_argument("--num-predict", type=int, default=700)
    parser.add_argument("--num-ctx", type=int, default=None)
    parser.add_argument("--timeout", type=float, default=1800)
    args = parser.parse_args()

    emit({"suite": args.suite, "base_url": args.base_url, "models": args.models})
    if args.suite == "transcribe":
        run_transcribe(args)
    elif args.suite == "extract":
        run_extract(args)
    else:
        run_pipeline(args)


if __name__ == "__main__":
    main()
