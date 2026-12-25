FROM node:24-slim AS base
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
ENV NODE_ENV=production HOSTNAME=0.0.0.0 PORT=3000
COPY --from=build /app/.next/standalone ./
COPY --from=build /app/.next/static ./.next/static
COPY --from=build /app/public ./public
COPY --from=build /app/dist/migrate.mjs /app/dist/reset-admin.mjs ./
COPY --from=build /app/drizzle ./drizzle
# The code stays owned by root. Only the cache and the data volume are writable.
RUN mkdir -p .next/cache /data && chown node:node .next/cache /data
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=10s --start-period=30s --start-interval=2s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"
# Migrations first; the server only starts if they succeed.
CMD ["sh", "-c", "node migrate.mjs && exec node server.js"]
