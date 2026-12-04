"""DocClassifier extraction engine.

A PaddleOCR-native cover reader: PP-OCRv5 supplies per-box text and confidence,
and everything after it is deterministic. There is no vision language model in
this package by design, so every value the clerk sees can be traced to a box on
the page.
"""

__version__ = "0.1.0"
