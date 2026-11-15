import { mock, test } from 'node:test';
import assert from 'node:assert/strict';
import type { LookupAddress, LookupAllOptions } from 'node:dns';

// The resolver answers with two public addresses, unless a test says otherwise.
const lookup = mock.fn<(host: string, options: LookupAllOptions) => Promise<LookupAddress[]>>(
  async () => [
    { address: '104.16.4.34', family: 4 },
    { address: '104.16.5.34', family: 4 },
  ],
);
mock.module('node:dns/promises', { exports: { lookup } });
// Imported after the mock, so it gets it.
const { lookupAddresses } = await import('./lookupAddresses.ts');

test("asks the resolver for every IPv4 address, and answers with the resolver's", async () => {
  assert.deepEqual(await lookupAddresses('registry.npmjs.org'), ['104.16.4.34', '104.16.5.34']);
  assert.deepEqual(lookup.mock.calls.at(-1)?.arguments, [
    'registry.npmjs.org',
    { all: true, family: 4 },
  ]);
});

test('rejects an answer with no address', async () => {
  lookup.mock.mockImplementationOnce(async () => []);
  await assert.rejects(lookupAddresses('registry.npmjs.org'), {
    message: 'no address for registry.npmjs.org',
  });
});

test("rejects with the resolver's error when the lookup fails", async () => {
  const notFound = Object.assign(new Error('getaddrinfo ENOTFOUND registry.npmjs.org'), {
    code: 'ENOTFOUND',
  });
  lookup.mock.mockImplementationOnce(async () => {
    throw notFound;
  });
  await assert.rejects(lookupAddresses('registry.npmjs.org'), notFound);
});
