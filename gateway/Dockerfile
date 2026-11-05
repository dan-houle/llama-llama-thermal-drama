# Image for the gateway: Node and the files it runs. No dependencies, so no
# install step. compose.yaml runs it with a read-only root filesystem, no
# capabilities, and the logs directory mounted. The base image matches the
# agent's, so the two share layers.
FROM node:24-trixie-slim

# server.ts finds the logs directory from its own path, so /app stands in for
# the repo root and compose.yaml mounts /app/logs/gateway. package.json is here
# for "type": "module". Root-owned, so the gateway can't change its own code.
WORKDIR /app/gateway
COPY package.json server.ts gate.ts fold-system.ts ./

# Remove setuid and setgid bits (su, mount, passwd, ...), so nothing in the
# image can gain privileges, even if it's run without no-new-privileges.
RUN find / -xdev -perm /6000 -type f -exec chmod a-s {} +

# The base image's non-root user (uid 1000).
USER node
ENTRYPOINT ["node", "server.ts"]
