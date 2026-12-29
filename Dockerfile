# Debian 13 brings the client tools of PostgreSQL 17, the version of the database.
# The digest is that of the index for all platforms, so nobody can change the image unnoticed. Dependabot
# renews it every week. By hand: docker buildx imagetools inspect node:24-trixie-slim
FROM node:24-trixie-slim@sha256:fc3d17e5f2086c620cceb5410af6a7b1e44e6e3079865fbd991101784c896fe6 AS base
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

FROM base AS deps
COPY package.json package-lock.json ./
RUN npm ci

# No settings or secrets are needed to build.
FROM deps AS build
COPY . .
RUN npm run build && npm run build:commands

FROM base AS runner
# Connects the image on GitHub with this repository.
LABEL org.opencontainers.image.source=https://github.com/lucio-orlando/tellerwoche org.opencontainers.image.licenses=MIT
ENV NODE_ENV=production HOSTNAME=0.0.0.0 PORT=3000
RUN apt-get update && apt-get install -y --no-install-recommends age postgresql-client-17 && rm -rf /var/lib/apt/lists/*
COPY --from=build /app/.next/standalone ./
COPY --from=build /app/.next/static ./.next/static
COPY --from=build /app/public ./public
COPY --from=build /app/dist/*.mjs ./
COPY --from=build /app/drizzle ./drizzle
COPY scripts/backup.sh scripts/restore.sh scripts/check-archive.sh ./scripts/
# The code stays owned by root. Only the cache and the volumes are writable. New volumes take over the owner from here.
RUN mkdir -p .next/cache /data /backup-status && chown node:node .next/cache /data /backup-status
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=10s --start-period=30s --start-interval=2s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"
# The service "prepare" in compose.yaml migrates the database and loads the foods. This only checks that
# it has done so. With exec, the server gets the signals of Docker.
CMD ["sh", "-c", "node migrate.mjs --check && exec node server.js"]
