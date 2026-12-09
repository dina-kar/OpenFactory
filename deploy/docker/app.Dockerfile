# syntax=docker/dockerfile:1
# Build context: repository root.
FROM node:26-slim AS build
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH
# Node 26 no longer bundles corepack; pin pnpm to package.json "packageManager".
RUN npm install -g pnpm@11.27.0
WORKDIR /app
COPY . .
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm install --frozen-lockfile
RUN pnpm --filter @openfactory/contracts --filter @openfactory/db --filter @openfactory/core --filter @openfactory/web... build

FROM build AS prod-deps
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    CI=true pnpm install --frozen-lockfile --prod

FROM node:26-slim AS runtime
ENV NODE_ENV=production PORT=8080 WEB_DIST_DIR=/app/web
WORKDIR /app
COPY --from=prod-deps /app/package.json ./package.json
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=prod-deps /app/packages ./packages
COPY --from=prod-deps /app/apps/core ./apps/core
COPY --from=build /app/apps/web/dist /app/web
USER node
EXPOSE 8080
CMD ["node", "apps/core/dist/main.js"]
