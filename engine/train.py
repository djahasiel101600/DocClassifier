"""Classifier training from confirmed cover text.

The dataset is assembled by :mod:`engine.dataset`: the folder-per-type corpus
under ``dataset/`` plus every correction the API has exported. Training is
optional -- the regex rules already classify the six built-in types -- and it
exists so a clerk's corrections can eventually shift the boundary for cover
layouts the rules miss.

Artifacts are written to ``engine/models/`` and are only ever loaded from there;
they are produced by this module and never accepted from an upload.
"""
from __future__ import annotations

import pickle
from pathlib import Path
from typing import Any

from engine.classify import MODEL_DIR, _MODEL_PATH, _VECTORIZER_PATH
from engine.dataset import build_corpus


def train_classifier(dataset_dir: str | Path) -> dict[str, Any]:
    from sklearn.feature_extraction.text import TfidfVectorizer
    from sklearn.metrics import classification_report
    from sklearn.model_selection import train_test_split
    from sklearn.svm import LinearSVC

    root = Path(dataset_dir)
    if not root.is_dir():
        raise ValueError(f"Dataset directory not found: {root}")

    corpus = build_corpus(root)
    texts = corpus.texts
    labels = corpus.labels
    per_class = corpus.per_class

    if len(set(labels)) < 2:
        raise ValueError(
            "Training needs at least two document-type folders with text transcripts."
        )

    vectorizer = TfidfVectorizer(analyzer="char_wb", ngram_range=(3, 5), min_df=2)
    features = vectorizer.fit_transform(texts)

    validation = None
    stratify = labels if min(per_class.values()) >= 2 else None
    train_x, test_x, train_y, test_y = train_test_split(
        features, labels, test_size=0.25, random_state=13, stratify=stratify
    )
    model = LinearSVC()
    model.fit(train_x, train_y)
    predicted = model.predict(test_x)
    validation = classification_report(test_y, predicted, output_dict=True, zero_division=0)

    # Refit on everything once the held-out score is recorded.
    model.fit(features, labels)

    MODEL_DIR.mkdir(parents=True, exist_ok=True)
    with _MODEL_PATH.open("wb") as model_file:
        pickle.dump(model, model_file)
    with _VECTORIZER_PATH.open("wb") as vectorizer_file:
        pickle.dump(vectorizer, vectorizer_file)

    return {
        "documents": len(texts),
        "classes": len(set(labels)),
        "perClass": per_class,
        "corrections": corpus.corrections,
        "validation": {
            "accuracy": round(float(validation["accuracy"]), 3),
            "macroF1": round(float(validation["macro avg"]["f1-score"]), 3),
        },
        "datasetPath": str(root),
        "artifacts": [str(_MODEL_PATH), str(_VECTORIZER_PATH)],
    }
