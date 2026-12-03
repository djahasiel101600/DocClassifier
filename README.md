# Dolku Track

Local full-stack binder inventory application.

## Run locally

Prerequisites: Node.js 20+ and Python 3.10+.

1. Install the Node dependencies with `npm install`.
2. Create and activate a Python environment, then install `requirements.txt`.
3. Copy `.env.example` to `.env` and configure the selected OCR provider.
4. Initialize SQLite with `npm run migrate`.
5. Start the OCR API in one terminal and the application with `npm run dev` in another.

PowerShell:

```powershell
py -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
uvicorn app:app --host 127.0.0.1 --port 8000
```

In a second terminal:

```powershell
npm install
npm run migrate
npm run dev
```

On Ubuntu/Linux, use `python3 -m venv .venv`, `. .venv/bin/activate`, and
`uvicorn app:app --host 127.0.0.1 --port 8000` in the first terminal. Run
`npm install`, `npm run migrate`, and `npm run dev` in the second.

The browser calls the Node API; Node forwards cover images to the Python OCR
service at `OCR_SERVICE_URL`. The Python service performs transcription,
classification, and type-specific extraction.

## Deploy with Docker Compose

Prerequisites: Docker Engine with the Compose v2 plugin, and the external
`jdp-network` network already created and joined by the `cloudflare` tunnel
container.

1. Confirm the network exists: `docker network inspect jdp-network`
2. From this directory, build and start both application services:
   `docker compose up -d --build`
3. Check startup and health: `docker compose ps` and `docker compose logs -f`
4. Configure the Cloudflare Tunnel hostname's origin service as
   `http://dolku-track:3000`.

The Node application and OCR service attach to `jdp-network` and publish no host
ports. Configure Cloudflare Tunnel only for the Node service at
`http://dolku-track:3000`; Node contacts the OCR service internally at
`http://dolku-track-ocr:8000`. The OCR API has no public hostname. SQLite and
uploaded cover images are persisted in `dolku-track-sqlite-data`; trained
classifier artifacts are persisted in `dolku-track-ocr-models`. The dataset is
read from the host's `src/dataset` directory.
Set `OCR_PROVIDER=openrouter` to use OpenRouter. Configure
`OPENROUTER_API_KEY`; `OPENROUTER_MODEL` defaults to `openrouter/free`, which
selects an available free model. Free-model availability and OCR quality can
vary. Cover images are sent to OpenRouter and its selected model provider.

To use the hosted Ollama server, set `OCR_PROVIDER=ollama`,
`OLLAMA_MODEL=glm-ocr:q8_0`, and
`OLLAMA_BASE_URL=https://ollama.jdp-homelab.space`. This HTTPS endpoint also
works from Docker and local development. The public endpoint must remain
protected by your reverse proxy, Cloudflare Access policy, or equivalent
authentication and network controls; do not expose the Ollama API anonymously.
For a Cloudflare Access-protected endpoint, optionally set both
`OLLAMA_CF_ACCESS_CLIENT_ID` and `OLLAMA_CF_ACCESS_CLIENT_SECRET`. The OCR
client sends them as `CF-Access-Client-Id` and `CF-Access-Client-Secret`
headers. Keep these service-token values in your uncommitted `.env`; do not
commit them.
The Python service sends one cover at a time to Ollama. Each Ollama OCR stage
gets a 10-minute response window by default; configure
`GLM_OCR_TIMEOUT_SECONDS` for provider requests and
`OCR_SERVICE_REQUEST_TIMEOUT_MS` for the full two-stage request. OpenRouter
uses `OPENROUTER_REQUEST_TIMEOUT_SECONDS` per stage. Other staged covers remain
queued while extraction runs, and timed-out covers stay available for retry.

Cover images are sent to the selected provider. With Ollama, they go to the
configured Ollama endpoint rather than OpenRouter.
Back up the named volume before upgrading or removing the deployment.

## OCR training data and evaluation

The shared OCR service first transcribes the cover, applies deterministic rules
and the trained TF-IDF/Linear SVM fallback, then runs a type-specific extraction
prompt. It supports both Ollama and OpenRouter. `GLM_OCR_MOCK=true` enables
local fixtures; mock output is for development only.

Every training image must have a matching UTF-8 transcript sidecar. Training
uses these verified sidecars consistently; it does not call the live model to
silently create training labels. Store training data under
`src/dataset/<DOCUMENT_TYPE>/`:

```text
src/dataset/
  REPORT_CHECK_ISSUED/
    checks-001.jpg
    checks-001.txt
  REPORT_LIQUIDATION/
    liquidation-001.jpg
    liquidation-001.txt
  validation/
    REPORT_CHECK_ISSUED/
      checks-holdout-001.jpg
      checks-holdout-001.txt
```

Use one of `REPORT_CHECK_ISSUED`, `REPORT_LIQUIDATION`, `REPORT_ADA`,
`EQUIPMENT_MONTHLY`, `FUEL_TRIP_TICKET`, or `CONSTRUCTION_PROJECT` as the
class directory name. Keep validation examples separate from training examples
and from the same binder/capture session. Training reports per-class counts,
warnings for underrepresented types, and validation metrics when a
`validation/` split exists. Without a holdout set, it explicitly reports that
accuracy has not been measured. A successful training run alone does not
demonstrate 95–97% accuracy. Until field-level confidence has been calibrated
on a blind set, extraction results are capped at medium confidence when the
type, title, date, and BND ID are present; otherwise they are low and should be
reviewed before indexing.

For local development, open `http://127.0.0.1:8000/docs` and run `POST /train`.
In Docker, run training from the OCR container:

```sh
docker compose exec dolku-track-ocr python -c "from src.classifier.train import train_classifier; print(train_classifier())"
```

The model files are stored in the `dolku-track-ocr-models` volume under
`src/classifier/artifacts/`. If training reports missing pairs, fix those
sidecars before retrying. Do not use the reported training sample count as an
accuracy score.

Run the classifier and mock-pipeline tests with:

```powershell
.\.venv\Scripts\python.exe -m unittest tests.test_document_pipeline -v
```
