"""Geometry-preserving container for one page's recognised text.

The vision-LLM pipeline received a single opaque string, which forced every
downstream rule to guess where one line ended and the next began. PP-OCR returns
a polygon per text box, so this module keeps the geometry: line ids, boxes and
per-box scores travel with the text all the way to the API response.

Two views are derived and used everywhere downstream:

``spaced``    the recognised text, one line per visual row
``squashed``  the same text reduced to A-Z0-9 with no separators, plus a map
              from each squashed character back to its line id

PP-OCR drops the gaps inside condensed all-caps runs ("REPORT OF CHECK ISSUED"
arrives as "REPORTOFCHECKISSUED"), so the squashed view is what the classifier
and the code-shaped rules actually match against, while the spaced view is what
a human reads and what the response returns.
"""
from __future__ import annotations

import statistics
from dataclasses import dataclass, field
from typing import Any, Iterable, Sequence

# Boxes whose top edges fall inside half a median line height of each other are
# treated as one visual row. Chosen to match the evaluation harness that produced
# the accuracy numbers this pipeline is measured against.
ROW_BUCKET_FRACTION = 0.5


@dataclass(frozen=True)
class TextLine:
    """One recognised text box."""

    id: int
    text: str
    score: float
    box: tuple[int, int, int, int]
    rotation: float = 0.0

    @property
    def height(self) -> int:
        return max(1, self.box[3] - self.box[1])

    @property
    def width(self) -> int:
        return max(1, self.box[2] - self.box[0])

    def as_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "text": self.text,
            "score": round(self.score, 3),
            "box": list(self.box),
            "rotation": self.rotation,
        }


@dataclass
class LineSet:
    """The full read of one page, in reading order."""

    lines: list[TextLine] = field(default_factory=list)
    width: int = 0
    height: int = 0
    page_rotation: float = 0.0
    _squashed: str = field(default="", init=False, repr=False)
    _squash_map: list[int] = field(default_factory=list, init=False, repr=False)

    def __post_init__(self) -> None:
        self._rebuild_squashed()

    def _rebuild_squashed(self) -> None:
        characters: list[str] = []
        owners: list[int] = []
        for line in self.lines:
            for character in line.text.upper():
                if character.isalnum():
                    characters.append(character)
                    owners.append(line.id)
        self._squashed = "".join(characters)
        self._squash_map = owners

    # -- views ---------------------------------------------------------------

    @property
    def spaced(self) -> str:
        return "\n".join(line.text for line in self.lines)

    @property
    def squashed(self) -> str:
        return self._squashed

    def line_for_squash_index(self, index: int) -> TextLine | None:
        if 0 <= index < len(self._squash_map):
            return self.line(self._squash_map[index])
        return None

    def line(self, line_id: int) -> TextLine | None:
        for line in self.lines:
            if line.id == line_id:
                return line
        return None

    # -- aggregate signals ---------------------------------------------------

    @property
    def mean_score(self) -> float:
        if not self.lines:
            return 0.0
        return statistics.fmean(line.score for line in self.lines)

    @property
    def low_share(self) -> float:
        if not self.lines:
            return 0.0
        low = sum(1 for line in self.lines if line.score < 0.6)
        return low / len(self.lines)

    @property
    def blank(self) -> bool:
        """No text, or nothing the recogniser actually believed it saw."""
        if not self.lines:
            return True
        with_text = [line for line in self.lines if line.text.strip()]
        if not with_text:
            return True
        return all(line.score < 0.5 for line in with_text)

    # -- construction --------------------------------------------------------

    @classmethod
    def from_rows(
        cls,
        rows: Iterable[Sequence[Any]],
        *,
        width: int = 0,
        height: int = 0,
        page_rotation: float = 0.0,
    ) -> "LineSet":
        """Build an ordered LineSet from ``(text, score, polygon)`` tuples.

        ``polygon`` is the four-corner box PP-OCR returns, or a pre-computed
        ``(x0, y0, x1, y1)`` tuple.
        """
        prepared: list[tuple[float, float, float, str, float, tuple[int, int, int, int]]] = []
        for row in rows:
            text, score, polygon = _unpack(row)
            cleaned = " ".join(str(text).split())
            if not cleaned or not polygon:
                continue
            x0, y0, x1, y1 = _bounds(polygon)
            prepared.append(
                (float(y0), float(x0), float(y1 - y0), cleaned, float(score), (x0, y0, x1, y1))
            )
        if not prepared:
            return cls(lines=[], width=width, height=height, page_rotation=page_rotation)

        # Group into visual rows, then order left to right inside each row.
        bucket = max(1.0, statistics.median(item[2] for item in prepared) * ROW_BUCKET_FRACTION)
        prepared.sort(key=lambda item: (round(item[0] / bucket), item[1]))

        lines: list[TextLine] = []
        for index, item in enumerate(prepared):
            lines.append(
                TextLine(
                    id=index,
                    text=item[3],
                    score=max(0.0, min(1.0, item[4])),
                    box=item[5],
                    rotation=page_rotation,
                )
            )
        return cls(lines=lines, width=width, height=height, page_rotation=page_rotation)

    def to_dicts(self, limit: int = 80) -> list[dict[str, Any]]:
        """Payload-safe view: longest lines first, capped, returned in page order."""
        ordered = sorted(self.lines, key=lambda line: len(line.text), reverse=True)[:limit]
        return [line.as_dict() for line in sorted(ordered, key=lambda line: line.id)]


def _unpack(row: Sequence[Any]) -> tuple[str, float, Any]:
    text = str(row[0])
    score = float(row[1])
    polygon = row[2] if len(row) > 2 else None
    return text, score, polygon


def _bounds(polygon: Any) -> tuple[int, int, int, int]:
    """Accept either a corner polygon or an ``(x0, y0, x1, y1)`` box."""
    if not polygon:
        return (0, 0, 0, 0)
    first = polygon[0]
    if isinstance(first, (list, tuple)):
        xs = [float(point[0]) for point in polygon]
        ys = [float(point[1]) for point in polygon]
        return (int(min(xs)), int(min(ys)), int(max(xs)), int(max(ys)))
    x0, y0, x1, y1 = (float(value) for value in polygon[:4])
    return (int(min(x0, x1)), int(min(y0, y1)), int(max(x0, x1)), int(max(y0, y1)))
