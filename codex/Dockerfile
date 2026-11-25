# Codex, its settings, and how it starts. compose.openai.yaml and sandbox.sh run
# it. It builds from the repo root; Dockerfile.dockerignore limits what the
# build sees.

# Build stage, so pnpm stays out of the final image. Installs Codex at the
# version and hashes in pnpm-lock.yaml: the frozen install fails on any
# mismatch, which deploy alone doesn't check. Only the platform's own binary
# is installed. Keep pnpm's version in step with mise.toml. No audit: it sends
# the dependency list to the registry.
FROM node:24-trixie-slim AS codex
RUN npm install --global --no-audit --no-fund pnpm@12.22.0
WORKDIR /build
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY codex/package.json codex/
RUN pnpm install --frozen-lockfile --prod --filter ltd-codex
RUN pnpm --filter ltd-codex --prod deploy /opt/codex

FROM node:24-trixie-slim

RUN apt-get update \
  && apt-get install -y --no-install-recommends \
  ca-certificates \
  curl \
  git \
  jq \
  less \
  procps \
  python3 \
  ripgrep \
  unzip \
  vim \
  xz-utils \
  && rm -rf /var/lib/apt/lists/*

# For you rather than the agent, whose tool calls have no terminal: Codex's
# external editor opens in here.
ENV EDITOR=vim
COPY codex/vimrc.local /etc/vim/vimrc.local

COPY --from=codex /opt/codex /opt/codex
ENV PATH=/opt/codex/node_modules/.bin:$PATH

# Without this the locale is plain C, so shell tools treat text as bytes.
# C.UTF-8 is built into Debian's libc, so no locale package is needed.
ENV LANG=C.UTF-8

# After all software is installed: remove setuid and setgid bits (su, mount,
# passwd, ...), so nothing in the image can gain privileges, even if it's run
# without no-new-privileges.
RUN find / -xdev -perm /6000 -type f -exec chmod a-s {} +

# Codex's requirements and lowest config layer, root-owned on a read-only
# filesystem. README.md explains each value.
COPY codex/requirements.toml /etc/codex/requirements.toml
COPY codex/config.toml /etc/codex/config.toml

COPY --chmod=755 codex/codex-openai.sh /usr/local/bin/codex-openai.sh
ENTRYPOINT ["codex-openai.sh"]

# The non-root user the agent runs as, separate from the base image's unused
# `node` user, with its own group and a locked password. compose.openai.yaml
# mounts scratch space over its home directory.
RUN useradd --uid 1001 --user-group --create-home --shell /bin/bash agent
USER agent
WORKDIR /home/agent
