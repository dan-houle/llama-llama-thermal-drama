# The gateway, compiled, with its runtime dependencies. Builds from the repo
# root for the lockfile; Dockerfile.dockerignore keeps the tests out.

# Build stage: pnpm and the build tools stay out of the final image. Keep
# pnpm's version in step with packageManager in the root package.json. The
# store is a build cache, so a reinstall downloads only new packages. No
# audit: it sends the dependency list to the registry.
FROM node:24-trixie-slim AS build
RUN npm install --global --no-audit --no-fund pnpm@12.18.0
WORKDIR /build
# The install comes before the source, so a source edit reuses it.
COPY --parents package.json pnpm-lock.yaml pnpm-workspace.yaml gateway/package.json ./
RUN --mount=type=cache,id=ltd-pnpm-store,target=/pnpm-store,sharing=locked \
    pnpm install --frozen-lockfile --filter ltd-gateway --store-dir /pnpm-store
# The runtime dependencies alone, as files rather than links into pnpm's
# store, for the final image.
RUN --mount=type=cache,id=ltd-pnpm-store,target=/pnpm-store,sharing=locked \
    pnpm --filter ltd-gateway --prod deploy --store-dir /pnpm-store /deploy
COPY --parents gateway/tsconfig.json gateway/src/ ./
RUN pnpm --filter ltd-gateway build

FROM node:24-trixie-slim

# /app stands in for the repo root, so the log file is
# /app/logs/gateway/gateway.jsonl. package.json sets "type": "module".
# Root-owned, so the gateway can't change its code.
WORKDIR /app/gateway
COPY gateway/package.json ./
COPY --from=build /deploy/node_modules/ node_modules/
COPY --from=build /build/gateway/dist/ dist/

# Strip setuid and setgid bits, so nothing can gain privileges, even without
# no-new-privileges.
RUN find / -xdev -perm /6000 -type f -exec chmod a-s {} +

# The base image's non-root user (uid 1000).
USER node
ENTRYPOINT ["node", "dist/main.js"]
