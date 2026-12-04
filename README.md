# DocClassifier

Local full-stack binder registry with a native cover reader. Records-room staff
scan a binder cover, the engine reads the printed text, deterministic rules turn
that text into the five filing fields, and anything the engine cannot prove
lands in a review queue with the recognised boxes shown to the clerk.

There is **no language model in the read path**. Recognition comes from
PaddleOCR 3.x (PP-OCRv5 detection + recognition, document-orientation
classification, textline orientation) running locally on CPU. Extraction is
rules plus line geometry. The only way naming improves is a clerk correcting a
field, which is stored and folded back into the classifier and the re-spacing
lexicon.

## How a cover is read

Six layers, each independently testable. Only `engine/paddle_engine.py` touches
Paddle.

```
image bytes
   │
   ▼
[1] preprocess.py     decode / EXIF / cap to ENGINE_MAX_DIMENSION / deskew
   │
   ▼
[2] paddle_engine.py  PaddleOCR predict ─► LineSet (text, score, box, rotation)
   │                  Engine Protocol; FakeEngine implements it for tests
   ▼
[3] lineset.py        reading order, spaced + squashed views, line ids
   │
   ▼
[4] classify.py       squashed rules → custom keywords → linear model
   │
   ▼
[5] extract.py        label adjacency + regex over both views ─► fields + evidence
   │
   ▼
[6] confidence.py     line scores + rule strength + spacing certainty
   │
   ▼
DocumentResult (fields, reviewReasons, fieldEvidence, lines, engine info)
```

Two design consequences worth knowing before reading the code:

- **A blank or faded cover is a valid result.** It comes back `low` confidence
  with `blank_cover` in `reviewReasons`; it is not an error. The review queue is
  the fallback, not a retry.
- **Every value is traceable.** `fieldEvidence` names the lines a field was read
  from, and the scanner draws those boxes on the cover. That is what replaces
  asking a model to read the cover again.

## Run locally

Prerequisites: Node.js 20+ and Python 3.11+. Paddle is CPU-only here.

Engine (first terminal):

```powershell
py -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r engine\requirements.txt
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
uvicorn engine.app:app --host 127.0.0.1 --port 8100
```

Application (second terminal):

```powershell
npm install
npm run migrate
npm run dev
```

Open `http://127.0.0.1:3000`. The **Preload** button on the Batch Scanner page
calls `POST /api/engine/warmup` so the model load happens before the first
cover of a shift instead of during it.

The first engine start downloads the PP-OCRv5 weights to
`~/.paddlex/official_models`. After that the engine is fully offline.

### Working without Paddle

The whole rule stack runs against a fake engine, which is how CI tests it. Set:

```powershell
$env:ENGINE_FAKE = "1"
$env:ENGINE_FAKE_ROWS = "engine\tests\fixtures\fake-cover-rows.json"
uvicorn engine.app:app --port 8100
```

`FakeEngine` returns committed line sets, so no model is installed and no image
is decoded. The scanner, review panel, and correction loop all work in this mode.

## Deploy with Docker Compose

Prerequisites: Docker Desktop (Windows 11 / WSL2) or Docker Engine with the
Compose v2 plugin, an x86_64 host (Paddle's CPU wheels are manylinux x86_64
only), and the external `office-network` network already created and joined by
your Cloudflare tunnel container. If your shared network has another name, set
`DOCKER_NETWORK` instead of editing `compose.yaml`.

```powershell
docker network inspect office-network
docker compose up -d --build
docker compose ps
```

Add the public hostname in Cloudflare Zero Trust pointing at
`http://docclassifier:3000`. Neither service publishes a host port: Node reaches
the engine at `http://docclassifier-engine:8100`, and the engine has no public
hostname. If you need plain LAN access instead of the tunnel, add
`ports: ["3000:3000"]` to the `docclassifier` service.

Set `OCR_TRAINING_TOKEN` in `.env` before starting, or **Refine classifier** and
**Rebuild lexicon** will return unauthorized.

- `docclassifier-data` holds SQLite and uploaded covers.
- `docclassifier-engine-models` holds the trained classifier artifacts. The
  folder is gitignored, so a fresh clone seeds this volume empty and the engine
  runs the rule-based classifier until the first train.
- `docclassifier-engine-lexicon` holds the re-spacing vocabulary, seeded from
  the image so a fresh volume is never an empty vocabulary.
- `./dataset` is bind-mounted into both services: the Node process appends
  `corrections.jsonl`, the engine reads it.

Back up the volumes before upgrading or removing the deployment;
`docker compose down -v` destroys them.

**Model weights are baked into `Dockerfile.engine` at build time.** A
records-room box has no route to the internet, so a first-run download is a hard
failure rather than a slow start. The cache is written to
`PADDLE_PDX_CACHE_HOME` (`/home/engine/.paddlex`), not `/root/.paddlex`, so it is
visible to the unprivileged `engine` user at request time. Expect roughly 1.5 GB
for the engine image and a 15-20 minute first build that needs internet for pip
and the weight download.

## The learning loop

Everything a clerk corrects becomes training data on the same request that
updates the binder.

1. `PATCH /api/binders/:id/correction` updates the binder columns, inserts a row
   into `field_corrections`, and appends to `dataset/corrections.jsonl`.
2. The **Engine & Learning** page shows the corpus size and how many corrections
   are not yet folded in.
3. **Refine classifier** (`POST /api/engine/train`) retrains the document-type
   classifier over the folder corpus plus corrections.
4. **Rebuild lexicon** (`POST /api/engine/lexicon`) adds the words from
   corrected values to the re-spacing vocabulary.

The lexicon is what turns `SANJOSECIS` into `SAN JOSE CIS`. Re-spacing only
accepts splits where every piece is a known word; anything else is returned
verbatim and flagged `spacing_uncertain:<field>`, so the clerk sees the raw read
rather than a confidently wrong guess.

Both write endpoints require `OCR_TRAINING_TOKEN`. The browser sends the token
only with those requests and does not store it; keep the page on a trusted
network.

## Dataset layout

One folder per document type, each image paired with a UTF-8 transcript
sidecar:

```text
dataset/
  REPORT_CHECK_ISSUED/
    checks-001.jpg
    checks-001.txt
  REPORT_LIQUIDATION/
    liquidation-001.jpg
    liquidation-001.txt
  corrections.jsonl          # written by the app, read by the engine
```

Use one of `REPORT_CHECK_ISSUED`, `REPORT_LIQUIDATION`, `REPORT_ADA`,
`EQUIPMENT_MONTHLY`, `FUEL_TRIP_TICKET`, or `CONSTRUCTION_PROJECT` as the
directory name. Transcripts are verified sidecars only; the engine never labels
its own training data.

A custom document type is matched by its configured `detectionKeywords`. With no
keyword match it returns `UNKNOWN` and goes to review — that is the honest
behaviour now that there is no model to fall back to.

## Confidence and review

`DocumentResult.confidence` is `high`, `medium`, or `low`, and `reviewReasons`
explains anything outstanding: `blank_cover`, `engine_unavailable`,
`unknown_type`, `field_missing:<field>`, `spacing_uncertain:<field>`,
`low_confidence:<field>`, `rotated_label_unread`. The staged queue splits on
`reviewReasons.length > 0`, not a confidence cap.

Confidence is capped at `medium` until a blind-set calibration run passes. Until
then, treat `medium` as "read it, did not verify it".

## Tests

```powershell
.\.venv\Scripts\python.exe -m pytest -q     # engine, no Paddle needed
npm run lint                                # tsc --noEmit
npm test                                    # build + API contract tests
```

The Node tests start the server against a stubbed engine, so they cover the
proxy, the correction round-trip, and the corpus endpoints without any Python.

## Configuration

| Variable | Default | Meaning |
|---|---|---|
| `ENGINE_URL` | `http://127.0.0.1:8100` | Where the engine lives |
| `ENGINE_REQUEST_TIMEOUT_MS` | `120000` | Per-cover ceiling, clamped to 10s–600s |
| `ENGINE_MAX_DIMENSION` | `1600` | Longest side handed to the reader |
| `ENGINE_CONCURRENCY` | `1` | Covers in flight (Paddle sessions are not thread-safe) |
| `ENGINE_DEVICE` | `cpu` | Reported on `/api/engine/config` |
| `ENGINE_DET_MODEL` | `PP-OCRv5_mobile_det` | Detection model |
| `ENGINE_REC_MODEL` | `PP-OCRv5_mobile_rec` | Recognition model |
| `ENGINE_DATASET_DIR` | `<repo>/dataset` | Corpus the engine trains from |
| `ENGINE_LEXICON_PATH` | `engine/lexicon.json` | Re-spacing vocabulary |
| `ENGINE_FAKE` | unset | `1` swaps in `FakeEngine` |
| `DATASET_DIR` | `./dataset` | Where the app writes `corrections.jsonl` |
| `OCR_TRAINING_TOKEN` | unset | Enables schema, train, and lexicon writes |
| `PORT` / `DB_PATH` | `3000` / `./data/docclassifier.db` | Application |

If PP-OCRv5 mobile falls short on de-spaced covers, switch `ENGINE_DET_MODEL`
and `ENGINE_REC_MODEL` to the `server_*` variants. The rules are engine-agnostic,
so that is a configuration change, not a rewrite.
