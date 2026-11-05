# Image for running Claude Code against the local model server: Claude Code,
# its settings, and how it starts. compose.yaml and the launcher (sandbox.sh)
# run it with only the working repo and Claude Code's config dir mounted, a
# read-only root filesystem, and no capabilities. It builds from the repo root;
# Dockerfile.dockerignore limits what the build sees.

# Build stage, so pnpm stays out of the final image. Installs Claude Code at
# the version and hashes in pnpm-lock.yaml: the frozen install fails on any
# mismatch, which deploy alone doesn't check. Keep pnpm's version in step with
# packageManager in the root package.json. No audit: it sends the dependency
# list to the registry.
FROM node:24-trixie-slim AS claude-code
RUN npm install --global --no-audit --no-fund pnpm@12.16.1
WORKDIR /build
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY agent/package.json agent/
RUN pnpm install --frozen-lockfile --prod --filter ltd-agent
RUN pnpm --filter ltd-agent --prod deploy /opt/claude-code

FROM node:24-trixie-slim

# Tools the agent uses for everyday work in a project.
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

# Vim is for you rather than the agent, whose tool calls have no terminal.
# Claude Code runs in here, so its external editor (Ctrl+G) opens it.
ENV EDITOR=vim
COPY agent/vimrc.local /etc/vim/vimrc.local

COPY --from=claude-code /opt/claude-code /opt/claude-code
ENV PATH=/opt/claude-code/node_modules/.bin:$PATH

# Shell tools treat text as UTF-8 rather than bytes. Without it the locale is
# plain C: `wc -m` counts "café" as 5 characters, and `grep -i` doesn't match
# É to é. C.UTF-8 is built into Debian's libc, so no locale package is needed.
ENV LANG=C.UTF-8

# After all software is installed: remove setuid and setgid bits (su, mount,
# passwd, ...), so nothing in the image can gain privileges, even if it's run
# without the launcher's no-new-privileges.
RUN find / -xdev -perm /6000 -type f -exec chmod a-s {} +

# Claude Code's managed settings, its highest-precedence settings layer: no
# other settings file can override them, and they're root-owned on a
# read-only filesystem. README.md explains each value.
COPY agent/managed-settings.json /etc/claude-code/managed-settings.json

# How Claude Code starts: tools, permission mode, model and prompt variant.
COPY --chmod=755 agent/claude-local.sh /usr/local/bin/claude-local.sh
ENTRYPOINT ["claude-local.sh"]

# The non-root user the agent runs as (uid 1001), separate from the base
# image's unused `node` user (uid 1000): its own group only and a locked
# password. compose.yaml mounts a scratch area over its home directory, since
# the root filesystem is read-only.
RUN useradd --uid 1001 --user-group --create-home --shell /bin/bash agent
USER agent
WORKDIR /home/agent
