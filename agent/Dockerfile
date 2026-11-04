# Image for running Claude Code against the local model server: Claude Code,
# its settings, and how it starts. The launcher (sandbox.sh) runs it with
# only the working repo and Claude Code's config dir mounted, a read-only
# root filesystem, and no capabilities.

FROM node:24-trixie-slim

# Tools the agent uses for everyday work in a project.
RUN apt-get update \
  && apt-get install -y --no-install-recommends \
  ca-certificates \
  curl \
  git \
  jq \
  python3 \
  ripgrep \
  && rm -rf /var/lib/apt/lists/*

# Claude Code at the exact version and hashes in package-lock.json: `npm ci`
# fails if anything doesn't match. Its install script only copies the native
# binary out of the platform package; it doesn't download anything. No audit
# (it sends the dependency list to the registry) and no funding notices.
WORKDIR /opt/claude-code
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund && npm cache clean --force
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
COPY managed-settings.json /etc/claude-code/managed-settings.json

# How Claude Code starts: tools, permission mode, model and prompt variant.
COPY --chmod=755 claude-local.sh /usr/local/bin/claude-local.sh
ENTRYPOINT ["claude-local.sh"]

# The non-root user the agent runs as (uid 1001), separate from the base
# image's unused `node` user (uid 1000): its own group only and a locked
# password. The launcher mounts a scratch area over its home directory, since
# the root filesystem is read-only.
RUN useradd --uid 1001 --user-group --create-home --shell /bin/bash agent
USER agent
WORKDIR /home/agent
