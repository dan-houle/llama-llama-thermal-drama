---
title: The sandbox agent can reach rpcbind and rpc.statd in Docker Desktop's VM through its networks' bridge address
type: Bug
labels: agent, security
---

### What happens

The agent's two networks, `ltd-agent-gateway` and `ltd-agent-egress`, are `internal: true` bridges. Docker still gives an internal bridge an address in Docker Desktop's VM, the subnet's `.1`, and a container on the network reaches anything the VM listens on at every address through it. The VM listens that way with `rpcbind` (TCP and UDP 111) and `rpc.statd` (a dynamic port), so the agent can talk to both. The address is on the agent's own subnet, so this needs no route out, and the entrypoint's default-route check doesn't catch it.

`compose.yaml` says containers on these networks reach each other and nothing else. An exploitable flaw in either service, or in anything else that comes to listen in the VM, would be a way into the VM without a container escape, and the VM holds the guards' namespaces and the egress proxy.

Ports other containers publish aren't reachable this way: a port published on every address timed out.

### What should happen

Docker Desktop's VM has no address on the agent's networks, so the agent reaches the gateway and the egress proxy and nothing else.

### Steps to reproduce

On Docker Desktop on a Mac:

1. List what the VM listens on at every address. Expect `00000000:006F`, port 111, and the `rpc.statd` port.

   ```sh
   docker run --rm --net host node:24-trixie-slim cat /proc/net/tcp | awk '$4 == "0A" { print $2 }'
   ```

2. On a throwaway internal network, made as `compose.yaml` makes the agent's, connect to port 111 at the bridge's address. Expect `open`.

   ```sh
   docker network create --internal ltd-probe-internal
   gw=$(docker network inspect ltd-probe-internal --format '{{(index .IPAM.Config 0).Gateway}}')
   docker run --rm --network ltd-probe-internal -e GW="$gw" node:24-trixie-slim \
     bash -c 'timeout 3 bash -c "< /dev/tcp/$GW/111" && echo open'
   docker network rm ltd-probe-internal
   ```

### Versions

- Commit: c4c3198
- Docker Desktop: 4.101.0, Engine 29.10.1, Compose 5.8.1

### Notes

Docker documents the cause under [Gateway modes](https://docs.docker.com/engine/network/port-publishing/): in an internal network, "containers in the network can access host services listening on that bridge address (including services listening on "any" host address, `0.0.0.0` or `::`)".

The fix is `com.docker.network.bridge.gateway_mode_ipv4: isolated` in both networks' `driver_opts`, which needs Engine 28.0 or later and an internal network. The bridge then has no address, the first container takes `.1` itself, and the VM's addresses give "Network is unreachable". Container names, traffic between containers on the network, and a port a container on it publishes through its other network still work. A network keeps the options it was created with, so the change applies once the networks are recreated, for example after `docker compose down`. The networks have IPv6 off; turning it on would need `gateway_mode_ipv6: isolated` too.

Only the agent is exposed. The gateway's and the proxy's guards refuse these addresses in their own rules, and the Codex stack has no internal network.

### Privacy

- [x] No keys, tokens, or private prompts or code in this issue.
