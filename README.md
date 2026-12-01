# Dolku Track

Local full-stack binder inventory application.

## Run locally

Prerequisites: Node.js 20+.

1. Install dependencies: `npm install`
2. Copy `.env.example` to `.env`, set `OPENROUTER_API_KEY` for cover OCR, and optionally set `PORT`
3. Initialize the SQLite database: `npm run migrate`
4. Build and run locally: `npm run dev`

## Deploy with Docker Compose

Prerequisites: Docker Engine with the Compose v2 plugin, and the external
`jdp-network` network already created and joined by the `cloudflare` tunnel
container.

1. Confirm the network exists: `docker network inspect jdp-network`
2. From this directory, build and start Dolku Track: `docker compose up -d --build`
3. Check startup and health: `docker compose ps` and `docker compose logs -f`
4. Configure the Cloudflare Tunnel hostname's origin service as
   `http://dolku-track:3000`.

The Compose service attaches directly to `jdp-network` and publishes no host
port; the tunnel reaches it over Docker's internal network. SQLite and uploaded
cover images are persisted in the existing named volume
`dolku-track-sqlite-data`, with the SQLite database stored as
`dolku-track.db`.
Set `OPENROUTER_API_KEY` in the server's `.env` file to enable cover OCR.
`OPENROUTER_MODEL` defaults to `openrouter/free`, which selects an available
free model supporting image input and structured output; a specific model can
be set with this variable instead. Free-model availability and OCR quality can
vary. Cover images are sent to OpenRouter and its selected model provider.
Back up the named volume before upgrading or removing the deployment.
