import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addressRefusalReason } from './addressRefusalReason.ts';

test('allows public IPv4 addresses, including those just outside a refused network', () => {
  assert.equal(
    addressRefusalReason([
      '104.16.4.34',
      '140.82.112.3',
      '151.101.0.223',
      '9.255.255.255',
      '11.0.0.0',
      '100.63.255.255',
      '100.128.0.0',
      '172.15.255.255',
      '172.32.0.0',
      '223.255.255.255',
      // The registry's globally reachable ranges outside 192.0.0.0/24.
      '192.31.196.1',
      '192.52.193.1',
      '192.175.48.1',
    ]),
    null,
  );
});

test("refuses an address that isn't public IPv4", () => {
  for (const address of [
    '0.0.0.0',
    '10.0.0.1',
    '100.64.0.1',
    '127.0.0.1',
    '169.254.169.254',
    '172.17.0.1',
    '172.31.255.255',
    '192.0.0.1',
    '192.0.0.8',
    '192.0.0.9',
    '192.0.0.10',
    '192.0.0.170',
    '192.0.0.171',
    '192.0.2.1',
    '192.88.99.1',
    '192.88.99.2',
    '192.168.65.254',
    '198.18.0.1',
    '198.51.100.1',
    '203.0.113.1',
    '224.0.0.1',
    '240.0.0.1',
    '255.255.255.255',
    '2606:4700::6810:434',
    '::1',
    '::ffff:127.0.0.1',
    'not an address',
  ]) {
    assert.equal(
      addressRefusalReason([address]),
      `host resolves to ${address}, which isn't public`,
      address,
    );
  }
});

test('refuses public addresses mixed with one that is not, naming that one', () => {
  assert.equal(
    addressRefusalReason(['104.16.4.34', '192.168.65.254', '104.16.5.34']),
    "host resolves to 192.168.65.254, which isn't public",
  );
});
