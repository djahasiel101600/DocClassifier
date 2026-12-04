# ---------- build stage ----------
FROM node:22-bookworm-slim AS build

WORKDIR /app

# Toolchain needed because npm synthesizes `node-gyp rebuild` for better-sqlite3
RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 make g++ \
    && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json ./
RUN npm ci

COPY . .
RUN npm run build

# Produce a clean production-only node_modules for the runtime stage
RUN npm prune --omit=dev

# ---------- runtime stage ----------
FROM node:22-bookworm-slim AS runtime

ENV NODE_ENV=production \
    PORT=3000 \
    DB_PATH=/app/data/docclassifier.db

WORKDIR /app

COPY package.json package-lock.json ./

# Bring over the already-built production dependencies
COPY --from=build --chown=node:node /app/node_modules ./node_modules

COPY --from=build --chown=node:node /app/server.js ./server.js
COPY --from=build --chown=node:node /app/dist ./dist

RUN mkdir -p /app/data/covers && chown -R node:node /app

USER node

EXPOSE 3000

CMD ["node", "server.js"]