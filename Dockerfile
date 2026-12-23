# syntax=docker/dockerfile:1

# Stage 1: Base workspace with dependencies
FROM node:22-bookworm-slim AS deps
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json tsconfig.json ./
COPY packages/core/package.json ./packages/core/
COPY packages/db/package.json ./packages/db/
COPY packages/scanner/package.json ./packages/scanner/
COPY packages/subsonic/package.json ./packages/subsonic/
COPY packages/server/package.json ./packages/server/
COPY packages/web/package.json ./packages/web/
RUN pnpm install --frozen-lockfile

# Stage 2: Production-only backend dependencies (no devDependencies or frontend libs in runtime image)
FROM node:22-bookworm-slim AS prod-deps
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/core/package.json ./packages/core/
COPY packages/db/package.json ./packages/db/
COPY packages/scanner/package.json ./packages/scanner/
COPY packages/subsonic/package.json ./packages/subsonic/
COPY packages/server/package.json ./packages/server/
COPY packages/web/package.json ./packages/web/
RUN pnpm install --prod --frozen-lockfile --filter "!@sonora/web"

# Stage 3: Build web PWA
FROM deps AS build-web
COPY packages/core ./packages/core
COPY packages/web ./packages/web
RUN pnpm --filter @sonora/web build

# Stage 4: Build backend packages and server
FROM deps AS build-server
COPY packages/core ./packages/core
COPY packages/db ./packages/db
COPY packages/scanner ./packages/scanner
COPY packages/subsonic ./packages/subsonic
COPY packages/server ./packages/server
RUN pnpm exec tsc -b packages/core packages/db packages/scanner packages/subsonic packages/server

# Stage 5: Minimal Node runtime image with ffmpeg and non-root user
FROM node:22-bookworm-slim AS runtime
WORKDIR /app

RUN apt-get update && \
    apt-get install -y --no-install-recommends ffmpeg ca-certificates && \
    rm -rf /var/lib/apt/lists/* && \
    mkdir -p /app/packages/core /app/packages/db /app/packages/scanner /app/packages/subsonic /app/packages/server /app/packages/web /data /data/transcode-cache /data/covers /data/render-cache /music /media /mnt && \
    chown -R node:node /app /data /music /media /mnt

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000 \
    DATABASE_PATH=/data/sonora.db \
    MEDIA_ROOT=/music \
    EXTRA_MEDIA_ROOTS= \
    AUTO_CREATE_DEFAULT_LIBRARY=true \
    FS_WATCHER_ENABLED=true \
    FS_WATCHER_DEBOUNCE_MS=4000 \
    TRANSCODE_CACHE_DIR=/data/transcode-cache \
    COVER_CACHE_DIR=/data/covers \
    RENDER_CACHE_DIR=/data/render-cache \
    LOG_LEVEL=info

VOLUME ["/data", "/music"]

COPY --chown=node:node --from=prod-deps /app/node_modules ./node_modules
COPY --chown=node:node --from=prod-deps /app/packages/core/node_modules ./packages/core/node_modules
COPY --chown=node:node --from=prod-deps /app/packages/db/node_modules ./packages/db/node_modules
COPY --chown=node:node --from=prod-deps /app/packages/scanner/node_modules ./packages/scanner/node_modules
COPY --chown=node:node --from=prod-deps /app/packages/subsonic/node_modules ./packages/subsonic/node_modules
COPY --chown=node:node --from=prod-deps /app/packages/server/node_modules ./packages/server/node_modules
COPY --chown=node:node --from=prod-deps /app/package.json ./package.json
COPY --chown=node:node --from=build-server /app/packages/core/package.json ./packages/core/package.json
COPY --chown=node:node --from=build-server /app/packages/core/dist ./packages/core/dist
COPY --chown=node:node --from=build-server /app/packages/db/package.json ./packages/db/package.json
COPY --chown=node:node --from=build-server /app/packages/db/dist ./packages/db/dist
COPY --chown=node:node --from=build-server /app/packages/db/migrations ./packages/db/migrations
COPY --chown=node:node --from=build-server /app/packages/scanner/package.json ./packages/scanner/package.json
COPY --chown=node:node --from=build-server /app/packages/scanner/dist ./packages/scanner/dist
COPY --chown=node:node --from=build-server /app/packages/subsonic/package.json ./packages/subsonic/package.json
COPY --chown=node:node --from=build-server /app/packages/subsonic/dist ./packages/subsonic/dist
COPY --chown=node:node --from=build-server /app/packages/server/package.json ./packages/server/package.json
COPY --chown=node:node --from=build-server /app/packages/server/dist ./packages/server/dist
COPY --chown=node:node --from=build-web /app/packages/web/dist ./packages/web/dist

USER node
EXPOSE 3000 3443

HEALTHCHECK --interval=15s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || '3000') + '/healthz').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "packages/server/dist/bin.js"]
