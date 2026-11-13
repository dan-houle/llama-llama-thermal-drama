// Which addresses the proxy may connect to: public IPv4 only, so a name can't
// point it at a private network or this host.
import { BlockList, isIP } from 'node:net';

const NOT_PUBLIC_NETWORKS: [string, number][] = [
  ['0.0.0.0', 8], // this network
  ['10.0.0.0', 8], // private
  ['100.64.0.0', 10], // carrier-grade NAT
  ['127.0.0.0', 8], // loopback
  ['169.254.0.0', 16], // link-local, including cloud metadata
  ['172.16.0.0', 12], // private
  ['192.0.0.0', 24], // IETF protocol assignments
  ['192.0.2.0', 24], // documentation
  ['192.88.99.0', 24], // 6to4 relay
  ['192.168.0.0', 16], // private
  ['198.18.0.0', 15], // benchmarking
  ['198.51.100.0', 24], // documentation
  ['203.0.113.0', 24], // documentation
  ['224.0.0.0', 4], // multicast
  ['240.0.0.0', 4], // reserved, and broadcast
];

const NOT_PUBLIC = new BlockList();
for (const [network, prefix] of NOT_PUBLIC_NETWORKS) {
  NOT_PUBLIC.addSubnet(network, prefix, 'ipv4');
}

// True only for a public IPv4 address, so every IPv6 address is false.
export function isPublicAddress(address: string): boolean {
  return isIP(address) === 4 && !NOT_PUBLIC.check(address, 'ipv4');
}
