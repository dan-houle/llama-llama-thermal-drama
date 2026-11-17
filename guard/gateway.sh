#!/usr/bin/env bash
# Sets the rules for the network namespace the gateway shares with this
# container, then keeps the namespace alive. The gateway reaches llama-server on
# the Mac and nothing else: not the internet, not the Mac's other ports, and not
# DNS, which would be a way out too.
set -euo pipefail

# From /etc/hosts, which compose.yaml's extra_hosts writes. The entry has an
# IPv6 address too.
if ! hosts=$(getent ahostsv4 host.docker.internal); then
  echo "ltd-gateway-guard: host.docker.internal has no IPv4 address; not starting" >&2
  exit 1
fi
llama_server_ip=$(awk 'NR == 1 { print $1 }' <<< "$hosts")

# Routed packets skip OUTPUT, so this namespace routes nothing.
iptables -P FORWARD DROP
ip6tables -P FORWARD DROP

# Docker's DNS, which forwards from outside this namespace.
iptables -A OUTPUT -d 127.0.0.11 -j REJECT --reject-with icmp-admin-prohibited
iptables -A OUTPUT -o lo -j ACCEPT

# Replies, such as the gateway's answers to the agent.
iptables -A OUTPUT -m conntrack --ctstate ESTABLISHED,RELATED -j ACCEPT
iptables -A OUTPUT -p tcp -d "$llama_server_ip" --dport "$LLAMA_SERVER_PORT" \
  -m conntrack --ctstate NEW -j ACCEPT

# A refusal shows as "No route to host", distinct from a closed port.
iptables -A OUTPUT -j REJECT --reject-with icmp-admin-prohibited

ip6tables -A OUTPUT -o lo -j ACCEPT
ip6tables -A OUTPUT -j REJECT --reject-with icmp6-adm-prohibited

echo "ltd-gateway-guard: allowing new connections to $llama_server_ip:$LLAMA_SERVER_PORT only"

# For compose.yaml's health check, which the gateway waits for.
touch /run/guard-ready
exec sleep infinity
