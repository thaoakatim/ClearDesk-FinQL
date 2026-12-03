# --- Stage 0: Build toolchain (chỉ dùng để biên dịch better-sqlite3, không vào image cuối) ---
FROM node:22-slim AS build-base
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ \
  && rm -rf /var/lib/apt/lists/*

# --- Stage 1: Build Frontend SPA (dist/client) ---
FROM build-base AS builder
COPY package*.json ./
RUN npm ci
COPY . .
RUN mkdir -p public && npm run build

# --- Stage 2: Production dependencies (biên dịch sẵn better-sqlite3 đúng ABI) ---
FROM build-base AS prod-deps
COPY package*.json ./
RUN npm ci --omit=dev

# --- Stage 3: Clean Production Runtime (nhẹ, không mang theo python3/g++) ---
FROM node:22-slim AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=3000
ENV SQLITE_DB_PATH=/app/data/cleardesk.db

RUN apt-get update && apt-get install -y --no-install-recommends curl \
  && rm -rf /var/lib/apt/lists/*

COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=builder /app/package*.json ./
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/public ./public
COPY --from=builder /app/src ./src
# Ops scripts run inside the container: backup-db.mjs (before each deploy), smoke-live.mjs.
COPY --from=builder /app/scripts ./scripts
COPY --from=builder /app/tsconfig.json ./tsconfig.json
COPY --from=builder /app/tsconfig.server.json ./tsconfig.server.json

RUN mkdir -p /app/data

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD curl -fsS http://localhost:3000/api/health || exit 1

# Node runs directly (compose sets init: true), so SIGTERM reaches it and the SQLite WAL is
# checkpointed. `npm start` would put npm in between and swallow the signal.
CMD ["node", "--import", "tsx", "src/server/index.ts"]