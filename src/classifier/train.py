from __future__ import annotations

import pickle
from pathlib import Path
from typing import Any, Callable

from src.classifier.rules import (
    DOCUMENT_TYPES,
    MODEL_ARTIFACT_DIR,
    classify_by_rules,
)

IMAGE_SUFFIXES = {".jpg", ".jpeg", ".png", ".webp"}
DATASET_DIR = Path(__file__).resolve().parents[1] / "dataset"
VALIDATION_DIR = DATASET_DIR / "validation"
ARTIFACT_DIR = MODEL_ARTIFACT_DIR
RECOMMENDED_MINIMUM_PER_CLASS = 20


def _read_split(
    split_dir: Path,
    *,
    text_reader: Callable[[Path], str] | None = None,
) -> tuple[list[str], list[str], dict[str, int]]:
    texts: list[str] = []
    labels: list[str] = []
    per_class: dict[str, int] = {}
    errors: list[str] = []

    for class_dir in sorted(path for path in split_dir.iterdir() if path.is_dir()):
        if class_dir.name.casefold() in {"validation", "test"}:
            continue
        label = class_dir.name.upper()
        if label not in DOCUMENT_TYPES:
            errors.append(
                f"Unknown dataset class '{class_dir.name}'. "
                f"Use one of: {', '.join(sorted(DOCUMENT_TYPES))}."
            )
            continue

        images = [
            path
            for path in sorted(class_dir.iterdir())
            if path.is_file() and path.suffix.lower() in IMAGE_SUFFIXES
        ]
        image_stems = {image.stem.casefold() for image in images}
        transcripts = {
            path.stem.casefold(): path
            for path in class_dir.glob("*.txt")
            if path.is_file()
        }

        for image in images:
            transcript = image.with_suffix(".txt")
            if not transcript.is_file():
                errors.append(f"Missing transcript sidecar: {transcript}")
                continue
            try:
                text = (
                    text_reader(image)
                    if text_reader is not None
                    else transcript.read_text(encoding="utf-8")
                ).strip()
            except (OSError, UnicodeError) as exc:
                errors.append(f"Unable to read transcript for {image}: {exc}")
                continue
            if not text:
                errors.append(f"Transcript is empty: {transcript}")
                continue
            texts.append(text)
            labels.append(label)
            per_class[label] = per_class.get(label, 0) + 1

        for stem, transcript in transcripts.items():
            if stem not in image_stems:
                errors.append(f"Transcript has no matching image: {transcript}")

    if errors:
        raise ValueError("Dataset validation failed:\n- " + "\n- ".join(errors))
    return texts, labels, per_class


def _pipeline_prediction(
    text: str,
    model: Any,
    vectorizer: Any,
) -> str:
    rule_label = classify_by_rules(text)
    if rule_label:
        return rule_label
    return str(model.predict(vectorizer.transform([text]))[0])


def train_classifier(
    dataset_path: str | Path = DATASET_DIR,
    text_reader: Callable[[Path], str] | None = None,
) -> dict[str, Any]:
    """Train from paired image/transcript data and report limitations explicitly."""
    dataset_root = Path(dataset_path).expanduser().resolve()
    if not dataset_root.is_dir():
        raise ValueError(f"Dataset directory does not exist: {dataset_root}")

    training_dir = dataset_root
    if training_dir == VALIDATION_DIR.resolve():
        raise ValueError("The validation directory cannot be used as the training dataset.")

    texts, labels, per_class = _read_split(
        training_dir,
        text_reader=text_reader,
    )
    if len(set(labels)) < 2:
        raise ValueError("Training requires labeled OCR text from at least two document types.")

    from sklearn.feature_extraction.text import TfidfVectorizer
    from sklearn.svm import LinearSVC
    from sklearn.metrics import accuracy_score, classification_report, f1_score

    vectorizer = TfidfVectorizer(
        lowercase=True,
        strip_accents="unicode",
        ngram_range=(1, 2),
        sublinear_tf=True,
    )
    features = vectorizer.fit_transform(texts)
    model = LinearSVC(class_weight="balanced", random_state=42)
    model.fit(features, labels)

    warnings: list[str] = []
    missing_classes = sorted(DOCUMENT_TYPES - set(per_class))
    if missing_classes:
        warnings.append(
            "The trained model is missing supported classes: "
            + ", ".join(missing_classes)
            + "."
        )
    for label in sorted(DOCUMENT_TYPES.intersection(per_class)):
        if per_class[label] < RECOMMENDED_MINIMUM_PER_CLASS:
            warnings.append(
                f"{label} has {per_class[label]} sample(s); "
                f"{RECOMMENDED_MINIMUM_PER_CLASS} or more varied samples are recommended."
            )

    validation: dict[str, Any] | None = None
    validation_dir = dataset_root / "validation"
    if validation_dir.is_dir():
        validation_texts, validation_labels, validation_counts = _read_split(
            validation_dir,
            text_reader=text_reader,
        )
        if validation_texts:
            predictions = [
                _pipeline_prediction(text, model, vectorizer)
                for text in validation_texts
            ]
            class_labels = sorted(set(validation_labels))
            report = classification_report(
                validation_labels,
                predictions,
                labels=class_labels,
                output_dict=True,
                zero_division=0,
            )
            validation = {
                "samples": len(validation_texts),
                "accuracy": float(accuracy_score(validation_labels, predictions)),
                "macroF1": float(
                    f1_score(
                        validation_labels,
                        predictions,
                        labels=class_labels,
                        average="macro",
                        zero_division=0,
                    )
                ),
                "perClassSamples": validation_counts,
                "perClass": {
                    label: {
                        "precision": float(report[label]["precision"]),
                        "recall": float(report[label]["recall"]),
                        "f1": float(report[label]["f1-score"]),
                    }
                    for label in class_labels
                },
            }
        else:
            warnings.append("Validation directory contains no usable examples.")
    else:
        warnings.append(
            "No held-out validation set found; model accuracy has not been measured."
        )

    ARTIFACT_DIR.mkdir(parents=True, exist_ok=True)
    vectorizer_tmp = ARTIFACT_DIR / "vectorizer.pkl.tmp"
    model_tmp = ARTIFACT_DIR / "model.pkl.tmp"
    with vectorizer_tmp.open("wb") as vectorizer_file:
        pickle.dump(vectorizer, vectorizer_file)
    with model_tmp.open("wb") as model_file:
        pickle.dump(model, model_file)
    vectorizer_tmp.replace(ARTIFACT_DIR / "vectorizer.pkl")
    model_tmp.replace(ARTIFACT_DIR / "model.pkl")

    return {
        "images": len(texts),
        "classes": len(set(labels)),
        "perClass": per_class,
        "validation": validation,
        "warnings": warnings,
    }
