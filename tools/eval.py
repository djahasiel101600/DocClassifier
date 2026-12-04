"""Corpus evaluation over the 36 labelled dataset covers.

Gold is the hand-checked field set recorded in ``tools/eval/phase1-dataset-1400.json``
and the folder each cover sits in is its expected document type. Two numbers are
reported, and they answer different questions:

* per-field agreement -- how often the value matches gold, over the covers whose
  gold actually holds a value for that field;
* silent wrongs -- fields whose value is wrong *and* that the engine said nothing
  about. Without a language model in the loop this is the number that decides
  whether a wrong value can reach a binder unnoticed.

``volumeInfo`` gold is filled for only a few covers, so it is measured over those
and its gate is reported as pending rather than passed.

Results are written after every cover, so an engine crash costs one cover and
``--resume`` picks the run back up.

Usage (repo root, project venv)::

    python tools/eval.py
    python tools/eval.py --limit 4
    python tools/eval.py --resume
"""
from __future__ import annotations

import argparse
import json
import statistics
import sys
import time
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parents[1]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from engine.paddle_engine import PaddleEngine  # noqa: E402
from engine.pipeline import process_image  # noqa: E402

DATASET_DIR = REPO_ROOT / "dataset"
GOLD_PATH = REPO_ROOT / "tools" / "eval" / "phase1-dataset-1400.json"
FIELDS = ("title", "unitCode", "seriesCode", "dateCoverage", "volumeInfo")

# A stamp review names the mark it lost, not the field it belongs to.
REASON_FIELDS = {"volume_stamp_incomplete": "volumeInfo"}


def clean(value: Any) -> str:
    """Compare on content: case and runs of whitespace are not filing errors."""
    return " ".join(str(value or "").split()).casefold()


def reason_target(reason: str) -> str:
    kind, _, detail = reason.partition(":")
    return REASON_FIELDS.get(kind, detail or kind)


def read_cover(engine: PaddleEngine, cover: str) -> dict[str, Any]:
    path = DATASET_DIR / cover
    started = time.perf_counter()
    result = process_image(path.read_bytes(), engine=engine)
    return {
        "cover": cover,
        "seconds": round(time.perf_counter() - started, 2),
        "documentType": result.get("documentType", ""),
        "confidence": result.get("confidence", ""),
        "fields": {name: str(result.get(name, "")) for name in FIELDS},
        "reviewReasons": list(result.get("reviewReasons", [])),
        "fieldScores": dict(result.get("fieldScores", {})),
    }


def score_rows(rows: list[dict[str, Any]], gold: list[dict[str, Any]]) -> dict[str, Any]:
    truth = {entry["cover"]: entry for entry in gold}
    per_field: dict[str, dict[str, Any]] = {}
    silent: list[dict[str, str]] = []
    flags_raised = 0
    flags_spurious = 0

    for name in FIELDS:
        per_field[name] = {"correct": 0, "of": 0}

    type_hits = 0
    for row in rows:
        expected = truth[row["cover"]]
        if row["documentType"] == expected["expected_type"]:
            type_hits += 1
        for name in FIELDS:
            want = expected["gold_fields"].get(name, "")
            if not str(want).strip():
                continue  # gold prints nothing here; nothing to agree with
            per_field[name]["of"] += 1
            agrees = clean(row["fields"][name]) == clean(want)
            if agrees:
                per_field[name]["correct"] += 1
            flagged = any(reason_target(reason) == name for reason in row["reviewReasons"])
            if not agrees and not flagged and row["fieldScores"].get(name) != "low":
                silent.append(
                    {"cover": row["cover"], "field": name, "want": str(want), "got": row["fields"][name]}
                )
        for reason in row["reviewReasons"]:
            flags_raised += 1
            target = reason_target(reason)
            if target in FIELDS:
                want = str(expected["gold_fields"].get(target, ""))
                if want.strip() and clean(row["fields"][target]) == clean(want):
                    flags_spurious += 1

    for name, cell in per_field.items():
        cell["rate"] = round(cell["correct"] / cell["of"], 3) if cell["of"] else None

    seconds = [row["seconds"] for row in rows]
    return {
        "covers": len(rows),
        "typeAgreement": f"{type_hits}/{len(rows)}",
        "fields": per_field,
        "silentWrong": silent,
        "flags": {"raised": flags_raised, "spurious": flags_spurious},
        "seconds": {
            "median": round(statistics.median(seconds), 2) if seconds else None,
            "max": max(seconds) if seconds else None,
        },
        "volumeInfoGate": "pending gold",
    }


def print_summary(summary: dict[str, Any]) -> None:
    print(f"\ncovers={summary['covers']}  type={summary['typeAgreement']}  "
          f"median={summary['seconds']['median']}s  max={summary['seconds']['max']}s")
    for name, cell in summary["fields"].items():
        rate = "n/a" if cell["rate"] is None else f"{cell['rate']:.1%}"
        print(f"  {name:<13} {cell['correct']:>3}/{cell['of']:<3} {rate}")
    print(f"  flags raised={summary['flags']['raised']} spurious={summary['flags']['spurious']}")
    print(f"  silent wrong fields={len(summary['silentWrong'])}")
    for miss in summary["silentWrong"]:
        print(f"    ! {miss['cover']} {miss['field']}: want {miss['want']!r} got {miss['got']!r}")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--limit", type=int, default=0, help="only the first N covers")
    parser.add_argument("--out", type=Path, default=None, help="report path")
    parser.add_argument("--resume", action="store_true", help="keep covers already in the report")
    args = parser.parse_args()

    gold = json.loads(GOLD_PATH.read_text(encoding="utf-8"))["dataset"]
    if args.limit:
        gold = gold[: args.limit]
    out = args.out or REPO_ROOT / "tools" / "eval" / "phase3-1600.json"

    engine = PaddleEngine()
    engine.warm()
    info = engine.info.as_dict()

    rows: list[dict[str, Any]] = []
    if args.resume and out.exists():
        rows = json.loads(out.read_text(encoding="utf-8")).get("rows", [])
        done = {row["cover"] for row in rows}
        gold = [entry for entry in gold if entry["cover"] not in done]

    print(f"engine={info['name']} {info['version']} models={','.join(info['models'])}")
    for entry in gold:
        try:
            row = read_cover(engine, entry["cover"])
        except Exception as exc:  # noqa: BLE001 - one bad cover must not end the run
            print(f"  {entry['cover']:<40} FAILED {type(exc).__name__}: {exc}")
            continue
        rows.append(row)
        summary = score_rows(rows, json.loads(GOLD_PATH.read_text(encoding="utf-8"))["dataset"])
        out.write_text(
            json.dumps({"engine": info, "rows": rows, "summary": summary}, indent=2),
            encoding="utf-8",
        )
        print(f"  {entry['cover']:<40} {row['documentType']:<22} {row['seconds']:>5}s "
              f"{row['confidence']}")

    full_gold = json.loads(GOLD_PATH.read_text(encoding="utf-8"))["dataset"]
    summary = score_rows(rows, full_gold)
    out.write_text(json.dumps({"engine": info, "rows": rows, "summary": summary}, indent=2), encoding="utf-8")
    print_summary(summary)
    print(f"\nwrote {out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
