import { BlockList, isIPv4 } from 'node:net';

/**
 * From IANA's special-purpose IPv4 registry, every range it doesn't mark globally reachable, in
 * its order and with its names, plus multicast. Any private network falls in them, the host's,
 * Docker's and the LAN's included.
 *
 * Left off, since the registry marks them globally reachable:
 * - 192.0.0.9/32, Port Control Protocol Anycast (excluded anyway by the 192.0.0.0/24 block below)
 * - 192.0.0.10/32, Traversal Using Relays around NAT Anycast (excluded anyway by the 192.0.0.0/24
 *   block below)
 * - 192.31.196.0/24, AS112-v4
 * - 192.52.193.0/24, AMT
 * - 192.175.48.0/24, Direct Delegation AS112 Service
 *
 * Multicast, 224.0.0.0/4, is from IANA's IPv4 Multicast Address Space registry.
 *
 * @see https://www.iana.org/assignments/iana-ipv4-special-registry
 * @see https://www.iana.org/assignments/multicast-addresses
 */
const NOT_PUBLIC = new BlockList();
NOT_PUBLIC.addSubnet('0.0.0.0', 8, 'ipv4'); // "This network"
NOT_PUBLIC.addSubnet('0.0.0.0', 32, 'ipv4'); // "This host on this network"
NOT_PUBLIC.addSubnet('10.0.0.0', 8, 'ipv4'); // Private-Use
NOT_PUBLIC.addSubnet('100.64.0.0', 10, 'ipv4'); // Shared Address Space
NOT_PUBLIC.addSubnet('127.0.0.0', 8, 'ipv4'); // Loopback
NOT_PUBLIC.addSubnet('169.254.0.0', 16, 'ipv4'); // Link Local
NOT_PUBLIC.addSubnet('172.16.0.0', 12, 'ipv4'); // Private-Use
NOT_PUBLIC.addSubnet('192.0.0.0', 24, 'ipv4'); // IETF Protocol Assignments
NOT_PUBLIC.addSubnet('192.0.0.0', 29, 'ipv4'); // IPv4 Service Continuity Prefix
NOT_PUBLIC.addSubnet('192.0.0.8', 32, 'ipv4'); // IPv4 dummy address
NOT_PUBLIC.addSubnet('192.0.0.170', 32, 'ipv4'); // NAT64/DNS64 Discovery
NOT_PUBLIC.addSubnet('192.0.0.171', 32, 'ipv4'); // NAT64/DNS64 Discovery
NOT_PUBLIC.addSubnet('192.0.2.0', 24, 'ipv4'); // Documentation (TEST-NET-1)
NOT_PUBLIC.addSubnet('192.88.99.0', 24, 'ipv4'); // Deprecated (6to4 Relay Anycast)
NOT_PUBLIC.addSubnet('192.88.99.2', 32, 'ipv4'); // 6a44-relay anycast address
NOT_PUBLIC.addSubnet('192.168.0.0', 16, 'ipv4'); // Private-Use
NOT_PUBLIC.addSubnet('198.18.0.0', 15, 'ipv4'); // Benchmarking
NOT_PUBLIC.addSubnet('198.51.100.0', 24, 'ipv4'); // Documentation (TEST-NET-2)
NOT_PUBLIC.addSubnet('203.0.113.0', 24, 'ipv4'); // Documentation (TEST-NET-3)
NOT_PUBLIC.addSubnet('240.0.0.0', 4, 'ipv4'); // Reserved
NOT_PUBLIC.addSubnet('255.255.255.255', 32, 'ipv4'); // Limited Broadcast

NOT_PUBLIC.addSubnet('224.0.0.0', 4, 'ipv4'); // Multicast

// Why a host's addresses are refused, or null to connect to them. The proxy's network reaches the
// host, so a name must not resolve there, and one address that isn't public refuses them all.
// IPv4 only, so every IPv6 address is refused.
export function addressRefusal(addresses: string[]): string | null {
  for (const address of addresses) {
    if (!isIPv4(address) || NOT_PUBLIC.check(address, 'ipv4')) {
      return `host resolves to ${address}, which isn't public`;
    }
  }
  return null;
}
