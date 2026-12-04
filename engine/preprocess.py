"""Image normalisation for the PaddleOCR engine.

The previous pipeline capped the long side at ``OCR_VISION_MAX_DIMENSION``
because vision tokens scale with pixel area and dominated latency on a CPU host.
PP-OCR pays per pixel of detector input, not per token, so the cap here exists
only to keep detection memory bounded -- and it must stay above the resolution
the accuracy numbers were measured at. 1600 px is the evaluated ceiling; going
below 1400 silently costs field accuracy.

Decoding goes through Pillow so EXIF orientation is honoured and no JPEG
re-encode is needed: the recognised array is handed straight to PaddleOCR.
"""
from __future__ import annotations

import os
from io import BytesIO
from typing import TYPE_CHECKING

if TYPE_CHECKING:  # pragma: no cover - typing only
    import numpy as np

DEFAULT_MAX_DIMENSION = 1600
MIN_MAX_DIMENSION = 640


def max_dimension() -> int:
    raw = os.getenv("ENGINE_MAX_DIMENSION", "").strip()
    try:
        value = int(raw) if raw else DEFAULT_MAX_DIMENSION
    except ValueError:
        return DEFAULT_MAX_DIMENSION
    return max(MIN_MAX_DIMENSION, value)


def preprocess(image_bytes: bytes) -> "np.ndarray":
    """Decode, orient, resize and contrast-normalise a cover.

    Returns a BGR ``uint8`` array, which is the layout PaddleOCR's detectors
    expect from an OpenCV-style caller.
    """
    import numpy as np
    from PIL import Image, ImageEnhance, ImageOps, UnidentifiedImageError

    try:
        with Image.open(BytesIO(image_bytes)) as source:
            image = ImageOps.exif_transpose(source).convert("RGB")
    except (OSError, UnidentifiedImageError) as exc:
        raise ValueError("Unable to read the uploaded image.") from exc

    limit = max_dimension()
    if max(image.size) > limit:
        image.thumbnail((limit, limit), Image.Resampling.LANCZOS)

    image = ImageOps.autocontrast(image, cutoff=1)
    image = ImageEnhance.Contrast(image).enhance(1.15)

    # RGB -> BGR. The channel swap forces a copy, which keeps the array
    # contiguous for the detector regardless of Pillow's buffer layout.
    array = np.asarray(image, dtype=np.uint8)
    return array[:, :, ::-1].copy()
