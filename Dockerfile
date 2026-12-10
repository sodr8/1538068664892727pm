# syntax=docker/dockerfile:1.7

FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json bun.lock* package-lock.json* ./
RUN if [ -f package-lock.json ]; then npm ci; else npm install --no-audit --no-fund; fi

FROM node:22-alpine AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run lint \
  && npm test \
  && npm run build \
  && npm run build:server

FROM node:22-alpine AS prod-deps
WORKDIR /app
COPY package.json bun.lock* package-lock.json* ./
RUN if [ -f package-lock.json ]; then npm ci --omit=dev; else npm install --omit=dev --no-audit --no-fund; fi

FROM node:22-alpine AS runner
WORKDIR /app

ARG APP_VERSION=1.0.0
ARG GIT_SHA=local
ARG BUILD_DATE=unknown
ARG GITHUB_REPO=""

LABEL org.opencontainers.image.title="pizzaschleppa Music" \
      org.opencontainers.image.description="Minimalist Spotify-inspired FLAC & Audio Streaming Platform ready for Reverse Proxy deployment" \
      org.opencontainers.image.version="${APP_VERSION}" \
      org.opencontainers.image.revision="${GIT_SHA}" \
      org.opencontainers.image.created="${BUILD_DATE}" \
      org.opencontainers.image.licenses="Apache-2.0"

ENV NODE_ENV=production \
    PORT=3000 \
    DATA_DIR=/app/data \
    TRUST_PROXY=1 \
    ADMIN_USER="" \
    ADMIN_EMAIL="" \
    ADMIN_PASSWORD="" \
    APP_VERSION="${APP_VERSION}" \
    GIT_SHA="${GIT_SHA}" \
    UPDATE_GITHUB_REPO_DEFAULT="${GITHUB_REPO}"

RUN mkdir -p /app/data/uploads && chown -R node:node /app

COPY --from=prod-deps --chown=node:node /app/node_modules ./node_modules
COPY --from=builder --chown=node:node /app/package.json ./package.json
COPY --from=builder --chown=node:node /app/dist ./dist

USER node

EXPOSE 3000
VOLUME ["/app/data"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/api/health').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "dist/launcher.mjs"]
