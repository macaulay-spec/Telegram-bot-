# syntax=docker/dockerfile:1
# ------------------------------------------------------------------
# MovieBox Telegram Bot — single image, two entrypoints:
#   ENTRYPOINT_TARGET=server  → bot + HTTP API
#   ENTRYPOINT_TARGET=worker  → media worker (FFmpeg included)
# ------------------------------------------------------------------

FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm ci --no-audit --no-fund
COPY tsconfig.json ./
COPY src ./src
COPY worker ./worker
COPY scripts ./scripts
RUN npm run build && npm prune --omit=dev

FROM node:22-alpine AS runtime
# FFmpeg is required by the media worker.
RUN apk add --no-cache ffmpeg curl
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY package.json ./

EXPOSE 3000

CMD ["sh", "-c", "if [ \"$ENTRYPOINT_TARGET\" = \"worker\" ]; then node dist/worker/mediaWorker.js; else node dist/src/server.js; fi"]
