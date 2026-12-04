"""Training corpus assembly.

Two sources feed the classifier, and they are deliberately kept apart from the
trainer so both are inspectable on their own:

* the folder corpus that ships with the repo (one directory per document type,
  one ``.txt`` per cover), and
* ``corrections.jsonl``, which the API appends to every time a clerk disagrees
  with a field the engine read.

Corrections are the signal that matters. With no model in the runtime they are
the only feedback path, and they carry something the shipped corpus does not:
text the engine got wrong, next to the value a human says is right.

The lexicon is rebuilt from the same file. A corrected project title is exactly
the vocabulary the re-spacing step is missing, so the words a clerk types become
the words the next read can use.
"""
from __future__ import annotations

import json
import re
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

CORRECTIONS_FILE = "corrections.jsonl"
MIN_DOCUMENT_CHARS = 20
_WORD = re.compile(r"[A-Za-z]{2,}")
MIN_WORD_LENGTH = 2
MAX_WORD_LENGTH = 20


@dataclass
class Corpus:
    """Everything the trainer needs, in the intended class balance."""

    texts: list[str] = field(default_factory=list)
    labels: list[str] = field(default_factory=list)
    per_class: dict[str, int] = field(default_factory=dict)
    corrections: int = 0
    root: Path = Path(".")

    def add(self, text: str, label: str) -> None:
        self.texts.append(text)
        self.labels.append(label)
        self.per_class[label] = self.per_class.get(label, 0) + 1

    @property
    def classes(self) -> list[str]:
        return sorted(self.per_class)


def load_corrections(root: Path) -> list[dict[str, Any]]:
    """Read the correction export, skipping lines a partial write mangled."""
    path = Path(root) / CORRECTIONS_FILE
    if not path.is_file():
        return []
    records: list[dict[str, Any]] = []
    for line in path.read_text(encoding="utf-8", errors="replace").splitlines():
        line = line.strip()
        if not line:
            continue
        try:
            record = json.loads(line)
        except json.JSONDecodeError:
            continue
        if isinstance(record, dict):
            records.append(record)
    return records


def build_corpus(root: str | Path) -> Corpus:
    """Folder corpus plus every correction that carries a usable transcript."""
    base = Path(root)
    corpus = Corpus(root=base)

    if base.is_dir():
        for folder in sorted(path for path in base.iterdir() if path.is_dir()):
            for text_file in sorted(folder.glob("*.txt")):
                content = text_file.read_text(encoding="utf-8", errors="replace").strip()
                if len(content) < MIN_DOCUMENT_CHARS:
                    continue
                corpus.add(content, folder.name)

    for record in load_corrections(base):
        corpus.corrections += 1
        label = str(record.get("documentType", "")).strip()
        transcript = str(record.get("rawText", "")).strip()
        if not label or label == "UNKNOWN" or len(transcript) < MIN_DOCUMENT_CHARS:
            continue
        corpus.add(transcript, label)

    return corpus


def rebuild_lexicon(root: str | Path, lexicon_path: Path) -> dict[str, Any]:
    """Merge every word a clerk typed into the re-spacing lexicon.

    The lexicon is what turns ``SANJOSECIS`` back into ``SAN JOSE CIS``, so this
    is the half of the learning loop that pays off on the very next read. Words
    are taken from corrected values only: those are the ones a human has vouched
    for, and adding transcript vocabulary would teach the segmenter its own
    mistakes.
    """
    from engine import normalize

    words = {word.upper() for word in normalize.load_lexicon()}
    before = len(words)
    added: set[str] = set()
    for record in load_corrections(Path(root)):
        value = str(record.get("correctedValue", ""))
        for match in _WORD.finditer(value):
            word = match.group(0).upper()
            if MIN_WORD_LENGTH <= len(word) <= MAX_WORD_LENGTH and word not in words:
                added.add(word)
    words |= added

    payload = {
        "version": 2,
        "words": sorted(words),
        "note": (
            "Vocabulary for re-spacing de-spaced OCR runs. Merged from the "
            "confirmed corrections export by engine/dataset.rebuild_lexicon."
        ),
    }
    lexicon_path.write_text(
        json.dumps(payload, indent=2, ensure_ascii=False) + "\n", encoding="utf-8"
    )
    normalize.load_lexicon.cache_clear()
    return {
        "words": len(words),
        "added": sorted(added),
        "previousWords": before,
        "lexiconPath": str(lexicon_path),
    }
