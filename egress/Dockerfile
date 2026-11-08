# The egress proxy, compiled. Builds from the repo root for the lockfile;
# Dockerfile.dockerignore keeps the tests and mocks out.

# Build stage: pnpm and the build tools stay out of the final image. Keep
# pnpm's version in step with packageManager in the root package.json. The
# store is a build cache shared with the gateway's build. No audit: it sends
# the dependency list to the registry.
FROM node:24-trixie-slim AS build
RUN npm install --global --no-audit --no-fund pnpm@12.16.1
WORKDIR /build
# The install comes before the source, so a source edit reuses it.
COPY --parents package.json pnpm-lock.yaml pnpm-workspace.yaml egress/package.json ./
RUN --mount=type=cache,id=ltd-pnpm-store,target=/pnpm-store,sharing=locked \
    pnpm install --frozen-lockfile --filter ltd-egress --store-dir /pnpm-store
COPY --parents egress/tsconfig.json egress/src/ ./
RUN pnpm --filter ltd-egress build

FROM node:24-trixie-slim

# For issueCertificates.
RUN apt-get update \
 && apt-get install -y --no-install-recommends openssl \
 && rm -rf /var/lib/apt/lists/*

# /app stands in for the repo root, so main.js finds logs/ at /app/logs.
# package.json sets "type": "module". Root-owned, so the proxy can't change
# its code or allowlist.
WORKDIR /app/egress
COPY egress/package.json egress/allowlist.json ./
COPY --from=build /build/egress/dist/ dist/

# Strip setuid and setgid bits, so nothing can gain privileges, even without
# no-new-privileges.
RUN find / -xdev -perm /6000 -type f -exec chmod a-s {} +

# Mount point for the CA certificate volume the agent reads.
RUN mkdir /ca && chown node /ca

# The base image's non-root user (uid 1000).
USER node
ENTRYPOINT ["node", "dist/main.js"]
