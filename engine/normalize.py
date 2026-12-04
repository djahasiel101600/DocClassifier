"""Text normalisation: digit folding, stamp markers and free-text re-spacing.

Two different problems live here.

*Glyph confusion.* PP-OCR reads a zero as a capital O when it is flanked by
digits ("FUND:5O1LFPS", "2O26"). Folding only inside a digit run restores the
printed value without touching real words.

*Lost word gaps.* The recogniser drops the gaps inside condensed all-caps runs,
so "SAN JOSE CIS" arrives as "SANJOSECIS". Every letter is right and the value
is unusable as wording a clerk would read or search. A small lexicon of words
that actually appear on NIA covers, segmented by a dynamic-programming word
break, recovers most of them; anything it cannot segment is returned unchanged
and flagged so the review panel can say so instead of guessing.
"""
from __future__ import annotations

import json
import os
import re
from functools import lru_cache
from pathlib import Path

# Overridable so a container can mount the vocabulary somewhere writable: a
# rebuilt lexicon is worthless if it dies with the container.
LEXICON_PATH = Path(os.getenv("ENGINE_LEXICON_PATH") or Path(__file__).with_name("lexicon.json"))
MAX_WORD_LENGTH = 20

# Confusable glyphs, folded only where a digit proves the context so ordinary
# prose is untouched.
_DIGIT_FOLD = (
    (re.compile(r"(?<=\d)[Oo](?=\d)"), "0"),
    (re.compile(r"(?<=\d)[Il](?=\d)"), "1"),
    (re.compile(r"(?<=\d)[Ss](?=\d)"), "5"),
    # A zero that ends a number is flanked by a digit on one side only: the day
    # range "SEPTEMBER1-3O,2O26" keeps its trailing O because no digit follows
    # it. A capital O that a digit precedes and no letter or digit follows is
    # the printed zero -- no word puts an O there and then a comma or a stop.
    (re.compile(r"(?<=\d)[Oo](?![A-Za-z0-9])"), "0"),
)
_NON_ALNUM = re.compile(r"[^A-Z0-9]")
_ALPHA_RUN = re.compile(r"[A-Z]{4,}")


def fold_digits(text: str) -> str:
    if not text:
        return text
    for pattern, replacement in _DIGIT_FOLD:
        text = pattern.sub(replacement, text)
    return text


def squash(text: str) -> str:
    """Uppercase A-Z0-9 only -- the view every code-shaped rule matches on."""
    return _NON_ALNUM.sub("", text.upper())


def clean(value: str) -> str:
    return re.sub(r"\s+", " ", value).strip(" :|,;.-")


@lru_cache(maxsize=1)
def load_lexicon() -> frozenset[str]:
    try:
        raw = json.loads(LEXICON_PATH.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return frozenset()
    words = {str(word).strip().upper() for word in raw.get("words", []) if str(word).strip()}
    return frozenset(words)


def marker_present(text: str, marker: str) -> bool:
    """Is this stamp marker printed, allowing for a de-spaced transcript?

    "COA ORIGINAL FILE" arrives as "COAORIGINALFILE", so a word-boundary test
    misses text the cover plainly shows. The fallback only trusts a line whose
    capitals run to at least six characters, which keeps a three-letter marker
    from matching ordinary prose.
    """
    if re.search(rf"(?<![A-Za-z]){marker}(?![A-Za-z])", text, re.IGNORECASE):
        return True
    for line in text.splitlines():
        capitals = re.sub(r"[^A-Z]", "", line.upper())
        if len(capitals) >= 6 and marker in capitals:
            return True
    return False


def _segment(token: str, words: frozenset[str]) -> list[str] | None:
    """Split a de-spaced capital run into lexicon words, longest-first scoring.

    Every piece has to be a known word. An earlier version let single unknown
    letters bridge the gaps so it always found *some* split, which turned a run
    holding one unfamiliar word into "B A R A N G A Y": worse than leaving the
    token alone. An unsegmentable run now returns ``None`` and the caller keeps
    the text as read and marks the spacing uncertain.
    """
    length = len(token)
    if length == 0:
        return []
    best: list[tuple[int, list[str]] | None] = [None] * (length + 1)
    best[0] = (0, [])
    for end in range(1, length + 1):
        for start in range(max(0, end - MAX_WORD_LENGTH), end):
            if best[start] is None:
                continue
            piece = token[start:end]
            if piece not in words:
                continue
            # Squaring the length prefers few long words over many short ones,
            # which is what keeps "SANJOSECIS" from becoming "SAN JO SE CIS".
            candidate = (best[start][0] + len(piece) ** 2, best[start][1] + [piece])
            if best[end] is None or candidate[0] > best[end][0]:
                best[end] = candidate
    if best[length] is None:
        return None
    return best[length][1]


def respace_token(token: str, words: frozenset[str] | None = None) -> tuple[str, bool]:
    """Re-space one de-spaced capital run.

    Returns ``(value, certain)``. ``certain`` is true only when every piece is a
    known word and there is more than one piece -- a single-letter fallback or
    an unsegmentable run is reported as uncertain rather than silently trusted.
    """
    words = words if words is not None else load_lexicon()
    upper = token.upper()
    if len(upper) < 4 or not upper.isalpha():
        return token, True
    pieces = _segment(upper, words)
    if pieces is None:
        return token, False
    if len(pieces) < 2:
        # A run that is already one known word needs no joining; there is no
        # single-letter fallback left to worry about.
        return token, pieces == [upper]
    certain = all(piece in words for piece in pieces)
    return " ".join(pieces), certain


def respace_value(value: str, words: frozenset[str] | None = None) -> tuple[str, bool]:
    """Re-space every de-spaced capital run inside a value, keeping separators.

    Contract numbers print as hyphen-separated segments, so each segment is
    segmented independently and the separators are preserved verbatim.
    """
    words = words if words is not None else load_lexicon()
    if not value:
        return value, True

    def replace(match: re.Match[str]) -> str:
        return respace_token(match.group(0), words)[0]

    certain = True
    for match in _ALPHA_RUN.finditer(value.upper()):
        pieces = _segment(match.group(0), words)
        # A token that is already a single known word (ASDI, COB) is certain;
        # an unsegmentable run is flagged so the review panel can say so.
        if pieces is None:
            certain = False
    return _ALPHA_RUN.sub(replace, value.upper()), certain
