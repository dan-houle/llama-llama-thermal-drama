# The guards' image: iptables and a script per service, which sets the rules
# for the network namespace its service joins (compose.yaml).
FROM debian:trixie-slim

RUN apt-get update \
    && apt-get install --yes --no-install-recommends iptables \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /guard
COPY gateway.sh egress.sh ./

# Strip setuid and setgid bits, so nothing can gain privileges, even without
# no-new-privileges.
RUN find / -xdev -perm /6000 -type f -exec chmod a-s {} +

# Root, since iptables needs NET_ADMIN.
