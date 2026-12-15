---
kind: business_term
name: Business Glossary
category: business_term
scope:
    - '**'
---

### sticker
- Definition：A printable QR label carrying a binder identity code (e.g. BND-0051). Stickers are reserved in batches from a pool and printed as blank labels; the unused-reserved pool is indexed oldest-first so a position always maps to the same sticker.
- Aliases：QR sticker、reserved sticker

### unused reserved pool
- Definition：The set of stickers that have been reserved but not yet assigned to a binder; its size drives validation bounds for range printing and is displayed prominently with a pulse animation after a reservation.
- Aliases：pool、reserved pool

### Pre-Print tab
- Definition：The tab in the QR Label Sheets view where blank stickers and ranges of unused reserved stickers are previewed and sent to `window.print()`; the range panel lives here and reuses the existing blank-sticker preview grid.

### binder identity code
- Definition：The human-readable identifier embedded in a sticker's QR code, e.g. BND-0051; codes are generated as a contiguous range returned by the reserve endpoint.
- Aliases：BND code、sticker code

### corrections.jsonl
- Definition：Append-only corpus file written by the app under `dataset/corrections.jsonl` and read by the engine; every clerk correction becomes training data on the same request that updates the binder.
- Aliases：correction log

### Refine classifier
- Definition：The `POST /api/engine/train` action that retrains the document-type classifier over the folder corpus plus `corrections.jsonl`; protected by `OCR_TRAINING_TOKEN`.
- Aliases：train

### Rebuild lexicon
- Definition：The `POST /api/engine/lexicon` action that adds words from corrected values into the re-spacing vocabulary stored in `engine/lexicon.json`; also protected by `OCR_TRAINING_TOKEN`.
- Aliases：rebuild lexicon

### reviewReasons
- Definition：Array of reasons explaining why a cover did not resolve cleanly; values include `blank_cover`, `engine_unavailable`, `unknown_type`, `field_missing:<field>`, `spacing_uncertain:<field>`, `low_confidence:<field>`, `rotated_label_unread`. The staged queue splits on `reviewReasons.length > 0`, not a confidence cap.

### confidence
- Definition：One of `high`, `medium`, or `low` on a `DocumentResult`; capped at `medium` until a blind-set calibration run passes, so `medium` should be treated as 'read it, did not verify it'.

### FIELD_MISSING / SPACING_UNCERTAIN / LOW_CONFIDENCE
- Definition：Tagged review reasons (`field_missing:<field>`, `spacing_uncertain:<field>`, `low_confidence:<field>`) that name the specific field that failed, driving the review queue and the clerk's correction workflow.

### document type
- Definition：A category matched by configured `detectionKeywords` (e.g. `REPORT_CHECK_ISSUED`, `REPORT_LIQUIDATION`, `REPORT_ADA`, `EQUIPMENT_MONTHLY`, `FUEL_TRIP_TICKET`, `CONSTRUCTION_PROJECT`); no keyword match returns `UNKNOWN` and goes to review.
- Aliases：type

### sidecar transcript
- Definition：A UTF-8 `.txt` file paired with each cover image under `dataset/<TYPE>/`; transcripts are verification sidecars only — the engine never labels its own training data.
- Aliases：transcript

### learning loop
- Definition：The end-to-end flow where a clerk correction updates the binder, inserts a row into `field_corrections`, appends to `dataset/corrections.jsonl`, and can then be folded back into the classifier and re-spacing lexicon via Refine classifier / Rebuild lexicon.

### staged queue
- Definition：The review queue split on `reviewReasons.length > 0`; items are staged rather than immediately committed.

### record-room box
- Definition：An offline deployment target with no route to the internet; model weights are baked into the engine image at build time so a first-run download is a hard failure rather than a slow start.
