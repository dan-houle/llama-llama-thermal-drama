#!/usr/bin/env bash
# Sets the rules for the network namespace the egress proxy shares with this
# container, then keeps the namespace alive. The proxy reaches port 443 on
# public IPv4 addresses, and DNS through Docker's resolver, and nothing else:
# not the Mac, the LAN or other containers. Which hosts it may reach is the
# allowlist's job, since the rules know addresses, not names.
set -euo pipefail

refuse_range() {
  iptables -A OUTPUT -d "$1" -j REJECT --reject-with icmp-admin-prohibited
}

# Routed packets skip OUTPUT, so this namespace routes nothing.
iptables -P FORWARD DROP
ip6tables -P FORWARD DROP

# Includes Docker's DNS, which forwards from outside this namespace.
iptables -A OUTPUT -o lo -j ACCEPT

# Replies, such as the proxy's answers to the agent.
iptables -A OUTPUT -m conntrack --ctstate ESTABLISHED,RELATED -j ACCEPT

# Every range in IANA's special-purpose IPv4 registry that it doesn't mark
# globally reachable, in its order and with its names, then multicast from its
# multicast registry. Any private network falls in them.
#
# Left off, since the registry marks them globally reachable:
# - 192.0.0.9/32, Port Control Protocol Anycast, though 192.0.0.0/24 covers it
# - 192.0.0.10/32, Traversal Using Relays around NAT Anycast, though
#   192.0.0.0/24 covers it
# - 192.31.196.0/24, AS112-v4
# - 192.52.193.0/24, AMT
# - 192.175.48.0/24, Direct Delegation AS112 Service
#
# https://www.iana.org/assignments/iana-ipv4-special-registry
# https://www.iana.org/assignments/multicast-addresses
refuse_range 0.0.0.0/8 # "This network"
refuse_range 0.0.0.0/32 # "This host on this network"
refuse_range 10.0.0.0/8 # Private-Use
refuse_range 100.64.0.0/10 # Shared Address Space
refuse_range 127.0.0.0/8 # Loopback
refuse_range 169.254.0.0/16 # Link Local
refuse_range 172.16.0.0/12 # Private-Use
refuse_range 192.0.0.0/24 # IETF Protocol Assignments
refuse_range 192.0.0.0/29 # IPv4 Service Continuity Prefix
refuse_range 192.0.0.8/32 # IPv4 dummy address
refuse_range 192.0.0.170/32 # NAT64/DNS64 Discovery
refuse_range 192.0.0.171/32 # NAT64/DNS64 Discovery
refuse_range 192.0.2.0/24 # Documentation (TEST-NET-1)
refuse_range 192.88.99.0/24 # Deprecated (6to4 Relay Anycast)
refuse_range 192.88.99.2/32 # 6a44-relay anycast address
refuse_range 192.168.0.0/16 # Private-Use
refuse_range 198.18.0.0/15 # Benchmarking
refuse_range 198.51.100.0/24 # Documentation (TEST-NET-2)
refuse_range 203.0.113.0/24 # Documentation (TEST-NET-3)
refuse_range 240.0.0.0/4 # Reserved
refuse_range 255.255.255.255/32 # Limited Broadcast
refuse_range 224.0.0.0/4 # Multicast

iptables -A OUTPUT -p tcp --dport 443 -m conntrack --ctstate NEW -j ACCEPT

# A refusal shows as "No route to host", distinct from a closed port.
iptables -A OUTPUT -j REJECT --reject-with icmp-admin-prohibited

ip6tables -A OUTPUT -o lo -j ACCEPT
ip6tables -A OUTPUT -j REJECT --reject-with icmp6-adm-prohibited

echo "ltd-egress-guard: allowing new connections to port 443 on public IPv4 addresses only"

# For compose.yaml's health check, which the proxy waits for.
touch /run/guard-ready
exec sleep infinity
