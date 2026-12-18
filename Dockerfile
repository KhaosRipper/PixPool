FROM mirror.gcr.io/library/node:24-alpine AS builder

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json ./
COPY src ./src
RUN npm run build

FROM mirror.gcr.io/library/node:24-alpine AS runner
LABEL org.opencontainers.image.source="https://github.com/KhaosRipper/PixPool"
LABEL org.opencontainers.image.title="PixPool"
LABEL org.opencontainers.image.authors="KhaosRipper"
LABEL org.opencontainers.image.version="3.3.3"
LABEL net.unraid.docker.icon="https://raw.githubusercontent.com/KhaosRipper/PixPool/main/pixpool-icon.png"
LABEL net.unraid.docker.webui="http://[IP]:[PORT:3005]/"
LABEL net.unraid.docker.managed="dockerman"

RUN apk add --no-cache vips su-exec ffmpeg

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY --from=builder /app/dist ./dist
COPY src/views ./src/views
COPY public ./public

RUN mkdir -p /app/data

ENV NODE_ENV=production
ENV PORT=3005
ENV DATA_DIR=/app/data PUID=99 PGID=100
EXPOSE 3005

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD wget -qO- "http://127.0.0.1:${PORT}/healthz" >/dev/null || exit 1

VOLUME ["/app/data"]
COPY docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
RUN chmod 755 /usr/local/bin/docker-entrypoint.sh
ENTRYPOINT ["docker-entrypoint.sh"]
CMD ["node", "dist/server.js"]
