// A name's IPv4 addresses, from the system resolver. isPublicAddress allows
// only IPv4.
import { lookup as dnsLookup } from 'node:dns/promises';

export async function resolveIPv4(host: string): Promise<string[]> {
  const answers = await dnsLookup(host, { all: true, family: 4 });
  const addresses: string[] = [];
  for (const answer of answers) addresses.push(answer.address);
  return addresses;
}
