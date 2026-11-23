# The egress proxy, compiled, with its runtime dependencies. Builds from the
# repo root for the lockfile and the logger; Dockerfile.dockerignore keeps the
# tests out.

# Build stage: pnpm and the build tools stay out of the final image. Keep
# pnpm's version in step with mise.toml. The store is a build cache, so a
# reinstall downloads only new packages. No audit: it sends the dependency
# list to the registry.
FROM node:24-trixie-slim AS build
RUN npm install --global --no-audit --no-fund pnpm@12.22.0
WORKDIR /build

# The install comes before the source, so a source edit reuses it.
COPY --parents package.json pnpm-lock.yaml pnpm-workspace.yaml egress/package.json logger/package.json ./
RUN --mount=type=cache,id=ltd-pnpm-store,target=/pnpm-store,sharing=locked \
    pnpm install --frozen-lockfile --filter ltd-egress... --store-dir /pnpm-store

# Built before the deploy, which copies its dist/.
COPY --parents logger/tsconfig.json logger/tsconfig.build.json logger/src/ ./
RUN pnpm --filter ltd-logger build

# The runtime dependencies alone, as plain files that need no pnpm store, for
# the final image.
RUN --mount=type=cache,id=ltd-pnpm-store,target=/pnpm-store,sharing=locked \
    pnpm --filter ltd-egress --prod deploy --store-dir /pnpm-store /deploy
COPY --parents egress/tsconfig.json egress/tsconfig.build.json egress/src/ ./
RUN pnpm --filter ltd-egress build

# The allowlists become JSON here, so the final image needs no YAML parser.
COPY --parents egress/tools/ egress/allowlists/ ./
RUN pnpm --filter ltd-egress generate-allowlist-json

FROM node:24-trixie-slim

# openssl makes a new CA and leaf at each start, since Node can't make
# certificates.
RUN apt-get update \
    && apt-get install --yes --no-install-recommends openssl \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app/egress
COPY egress/package.json ./
COPY --from=build /deploy/node_modules/ node_modules/
COPY --from=build /build/egress/dist/ dist/
COPY --from=build /build/egress/allowlists/*.json allowlists/

# Strip setuid and setgid bits, so nothing can gain privileges, even without
# no-new-privileges.
RUN find / -xdev -perm /6000 -type f -exec chmod a-s {} +

# The base image's non-root user (uid 1000).
USER node
ENTRYPOINT ["node", "dist/main.js"]
