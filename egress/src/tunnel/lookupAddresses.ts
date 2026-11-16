import { lookup } from 'node:dns/promises';

// IPv4 only, since addressRefusal refuses IPv6. Rejects if there's none, so there's always a first
// address to connect to.
export async function lookupAddresses(host: string): Promise<[string, ...string[]]> {
  const answers = await lookup(host, { all: true, family: 4 });
  const [first, ...rest] = answers.map((answer) => answer.address);
  if (first === undefined) {
    throw new Error(`no address for ${host}`);
  }
  return [first, ...rest];
}
