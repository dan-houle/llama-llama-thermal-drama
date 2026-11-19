import { mock, test } from 'node:test';
import assert from 'node:assert/strict';
import type { LookupAddress } from 'node:dns';

// The resolver answers with two public addresses, unless a test says otherwise.
const lookup = mock.fn<(host: string) => Promise<LookupAddress[]>>(async () => [
  { address: '104.16.4.34', family: 4 },
  { address: '104.16.5.34', family: 4 },
]);
mock.module('node:dns/promises', { exports: { lookup } });
// Imported after the mock, so it gets it.
const { checkConnect } = await import('./checkConnect.ts');
const { exampleAllowlist } = await import('../policy/exampleAllowlist.mock.ts');

test('allows a listed host on port 443, with the first of its addresses', async () => {
  assert.deepEqual(
    await checkConnect({ connectTarget: 'registry.npmjs.org:443', allowlist: exampleAllowlist }),
    {
      result: 'allowed',
      connectHost: 'registry.npmjs.org',
      siteIpAddress: '104.16.4.34',
    },
  );
});

test('fails a target that is not host:port, with a 400', async () => {
  assert.deepEqual(
    await checkConnect({ connectTarget: 'registry.npmjs.org', allowlist: exampleAllowlist }),
    {
      result: 'failed',
      status: 400,
      clientMessage: 'CONNECT target must be host:port',
      error: 'CONNECT target must be host:port',
    },
  );
});

test('refuses a host or port the policy does not allow, without a lookup', async () => {
  const lookupsBefore = lookup.mock.callCount();

  assert.deepEqual(
    await checkConnect({ connectTarget: 'discord.com:443', allowlist: exampleAllowlist }),
    {
      result: 'refused',
      reason: 'host not allowed',
    },
  );
  assert.deepEqual(
    await checkConnect({ connectTarget: 'registry.npmjs.org:80', allowlist: exampleAllowlist }),
    {
      result: 'refused',
      reason: 'port not allowed',
    },
  );

  assert.equal(lookup.mock.callCount(), lookupsBefore);
});

test("fails a host that can't be resolved, with a 502 and the resolver's error", async () => {
  lookup.mock.mockImplementationOnce(async () => {
    throw new Error('getaddrinfo ENOTFOUND registry.npmjs.org');
  });
  assert.deepEqual(
    await checkConnect({ connectTarget: 'registry.npmjs.org:443', allowlist: exampleAllowlist }),
    {
      result: 'failed',
      status: 502,
      clientMessage: 'could not resolve the host',
      error: 'getaddrinfo ENOTFOUND registry.npmjs.org',
    },
  );
});

test("refuses a host with an address that isn't public, naming it", async () => {
  lookup.mock.mockImplementationOnce(async () => [
    { address: '104.16.4.34', family: 4 },
    { address: '192.168.65.254', family: 4 },
  ]);
  assert.deepEqual(
    await checkConnect({ connectTarget: 'registry.npmjs.org:443', allowlist: exampleAllowlist }),
    {
      result: 'refused',
      reason: "host resolves to 192.168.65.254, which isn't public",
    },
  );
});
