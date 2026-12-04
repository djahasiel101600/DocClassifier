"""PaddleOCR adapter and its test double.

Everything in this project that depends on Paddle lives in this module. The
rest of the engine consumes a :class:`~engine.lineset.LineSet`, so the rule and
extraction layers can be tested on a CPU-only runner with no Paddle install and
no model download.

The adapter is deliberately defensive about PaddleOCR's result shape. Version 3
returns ``Result`` objects that behave like mappings and the recognised payload
lives under ``res``; the exact nesting has moved between 3.x releases, so the
reader tries the documented paths in order and raises a named contract error
rather than silently returning an empty page. That error is what Phase 1
verification looks for if a Paddle upgrade changes the key names.
"""
from __future__ import annotations

import os
import time
from dataclasses import dataclass, field
from importlib.metadata import PackageNotFoundError, version as _package_version
from typing import TYPE_CHECKING, Any, Mapping, Protocol, Sequence

from engine.lineset import LineSet

if TYPE_CHECKING:  # pragma: no cover - typing only
    import numpy as np

ENGINE_NAME = "paddleocr"
DEFAULT_DET_MODEL = "PP-OCRv5_mobile_det"
DEFAULT_REC_MODEL = "PP-OCRv5_mobile_rec"


class EngineError(RuntimeError):
    """The engine could not be loaded or could not complete a read."""


def _installed_version() -> str:
    """PaddleOCR's version from its package metadata, without importing it."""
    try:
        return _package_version("paddleocr")
    except PackageNotFoundError:
        return ""
    except Exception:  # noqa: BLE001 - metadata is never worth failing a boot for
        return ""


class EngineContractError(EngineError):
    """PaddleOCR answered in a shape this adapter does not understand."""


@dataclass(frozen=True)
class EngineInfo:
    name: str
    version: str
    models: tuple[str, ...]
    device: str

    def as_dict(self) -> dict[str, Any]:
        return {
            "name": self.name,
            "version": self.version,
            "models": list(self.models),
            "device": self.device,
        }


class Engine(Protocol):
    """What the pipeline needs from an OCR engine."""

    def warm(self) -> None: ...

    def read(self, image: "np.ndarray") -> LineSet: ...

    @property
    def info(self) -> EngineInfo: ...


@dataclass
class FakeEngine:
    """Deterministic stand-in used by tests and by ``ENGINE_FAKE=1``.

    Rows are ``(text, score, box)`` tuples, exactly what a real read produces,
    so fixtures exercise the same ordering and confidence code as production.
    """

    rows: Sequence[Sequence[Any]] = field(default_factory=list)
    page_rotation: float = 0.0
    width: int = 0
    height: int = 0
    info: EngineInfo = field(
        default_factory=lambda: EngineInfo(
            name="fake",
            version="0",
            models=("fixture",),
            device="none",
        )
    )

    def warm(self) -> None:
        return None

    def read(self, image: "np.ndarray") -> LineSet:
        # A fixture carries no page of its own, so fall back to the image that was
        # handed in: the review panel places boxes as a percentage of these, and
        # that has to work in ENGINE_FAKE mode as well as in production.
        height, width = (image.shape[0], image.shape[1]) if hasattr(image, "shape") else (0, 0)
        return LineSet.from_rows(
            self.rows,
            width=self.width or int(width),
            height=self.height or int(height),
            page_rotation=self.page_rotation,
        )


class PaddleEngine:
    """Lazy PP-OCRv5 reader with document and textline orientation enabled.

    The loader is deferred because importing Paddle and materialising three
    models costs seconds and several hundred megabytes; a service that only
    answers ``/health`` should not pay for that. Orientation classification is
    the reason this engine was chosen: PP-OCR v4 with ``use_angle_cls`` handled
    only 0/180 degree flips, so a vertical spine label printed "ASDI IMO"
    arrived as garbage.
    """

    def __init__(
        self,
        *,
        device: str | None = None,
        det_model: str | None = None,
        rec_model: str | None = None,
        use_doc_orientation: bool = True,
        use_textline_orientation: bool = True,
    ) -> None:
        self.device = (device or os.getenv("ENGINE_DEVICE", "cpu")).strip().lower() or "cpu"
        self.det_model = det_model or os.getenv("ENGINE_DET_MODEL", "").strip() or DEFAULT_DET_MODEL
        self.rec_model = rec_model or os.getenv("ENGINE_REC_MODEL", "").strip() or DEFAULT_REC_MODEL
        self.use_doc_orientation = use_doc_orientation
        self.use_textline_orientation = use_textline_orientation
        self.mkldnn = os.getenv("ENGINE_MKLDNN", "0").strip().lower() in {"1", "true", "yes", "on"}
        self.last_ms = 0
        self._ocr: Any = None
        # Read from package metadata rather than from ``import paddleocr``: the
        # loader is lazy, and ``/health`` must still say which PaddleOCR is
        # installed before the first cover has paid for the model load.
        self._version = _installed_version()

    # -- lifecycle -----------------------------------------------------------

    def _load(self) -> Any:
        if self._ocr is not None:
            return self._ocr
        try:
            import paddleocr
        except Exception as exc:  # noqa: BLE001 - surfaced as a 503, never a crash
            raise EngineError(
                f"PaddleOCR is not installed or failed to import: {type(exc).__name__}: {exc}"
            ) from exc

        self._version = str(getattr(paddleocr, "__version__", "") or self._version)
        try:
            self._ocr = paddleocr.PaddleOCR(
                use_doc_orientation_classify=self.use_doc_orientation,
                use_doc_unwarping=False,
                use_textline_orientation=self.use_textline_orientation,
                text_detection_model_name=self.det_model,
                text_recognition_model_name=self.rec_model,
                device=self.device,
                # oneDNN cannot run the PP-OCRv5 detection graph on this Paddle
                # CPU build: every inference dies in the PIR executor with
                # "ConvertPirAttribute2RuntimeAttribute not support
                # [pir::ArrayAttribute<pir::DoubleAttribute>]" from
                # onednn_instruction.cc. The MKLDNN path is off by default so a
                # fresh checkout reads covers instead of raising on the first one.
                # Set ENGINE_MKLDNN=1 where oneDNN is healthy (the Linux image) to
                # get the speed back.
                enable_mkldnn=self.mkldnn,
            )
        except Exception as exc:  # noqa: BLE001
            raise EngineError(
                f"PaddleOCR could not initialise ({self.det_model} / {self.rec_model} on "
                f"{self.device}): {type(exc).__name__}: {exc}"
            ) from exc
        return self._ocr

    def warm(self) -> None:
        self._load()

    @property
    def info(self) -> EngineInfo:
        return EngineInfo(
            name=ENGINE_NAME,
            version=self._version or "unknown",
            models=(self.det_model, self.rec_model),
            device=self.device,
        )

    # -- read ----------------------------------------------------------------

    def read(self, image: "np.ndarray") -> LineSet:
        ocr = self._load()
        started = time.perf_counter()
        try:
            results = ocr.predict(input=image)
        except Exception as exc:  # noqa: BLE001
            raise EngineError(f"PaddleOCR inference failed: {type(exc).__name__}: {exc}") from exc
        self.last_ms = int((time.perf_counter() - started) * 1000)

        rows: list[tuple[str, float, Any]] = []
        page_rotation = 0.0
        for result in _as_list(results):
            payload = _payload(result)
            if page_rotation == 0.0:
                page_rotation = _page_rotation(payload)
            texts = _first_sequence(payload, "rec_texts")
            scores = _first_sequence(payload, "rec_scores")
            polygons = _first_sequence(payload, "rec_polys") or _first_sequence(payload, "dt_polys")
            if texts is None:
                raise EngineContractError(
                    "PaddleOCR returned a result without 'rec_texts'; the adapter needs "
                    "updating for this PaddleOCR version."
                )
            for index, text in enumerate(texts):
                score = float(scores[index]) if scores and index < len(scores) else 0.0
                polygon = polygons[index] if polygons and index < len(polygons) else None
                rows.append((str(text), score, polygon))

        height, width = (image.shape[0], image.shape[1]) if hasattr(image, "shape") else (0, 0)
        return LineSet.from_rows(
            rows,
            width=int(width),
            height=int(height),
            page_rotation=page_rotation,
        )


# -- result-shape helpers ---------------------------------------------------


def _as_list(results: Any) -> list[Any]:
    if results is None:
        return []
    if isinstance(results, (list, tuple)):
        return list(results)
    return [results]


def _payload(result: Any) -> Mapping[str, Any]:
    """Find the dict that carries ``rec_texts`` inside a PaddleOCR result."""
    candidate = getattr(result, "json", None)
    if isinstance(candidate, Mapping):
        inner = candidate.get("res", candidate)
        if isinstance(inner, Mapping):
            return inner
    if isinstance(result, Mapping):
        inner = result.get("res", result)
        if isinstance(inner, Mapping):
            return inner
    # Some 3.x builds expose the payload as attributes.
    if hasattr(result, "rec_texts"):
        return {
            "rec_texts": getattr(result, "rec_texts", None),
            "rec_scores": getattr(result, "rec_scores", None),
            "rec_polys": getattr(result, "rec_polys", None),
            "dt_polys": getattr(result, "dt_polys", None),
        }
    raise EngineContractError(
        f"PaddleOCR result of type {type(result).__name__} carries no readable payload."
    )


def _first_sequence(payload: Mapping[str, Any], key: str) -> list[Any] | None:
    value = payload.get(key)
    if value is None:
        return None
    try:
        return list(value)
    except TypeError:
        return None


def _page_rotation(payload: Mapping[str, Any]) -> float:
    """Page rotation reported by the document-orientation classifier, if any."""
    for key in ("doc_preprocessor_res", "doc_preprocessor", "preprocessor"):
        block = payload.get(key)
        if isinstance(block, Mapping):
            for angle_key in ("angle", "rotate_angle", "rotation"):
                angle = block.get(angle_key)
                if isinstance(angle, (int, float)):
                    return float(angle)
    return 0.0
