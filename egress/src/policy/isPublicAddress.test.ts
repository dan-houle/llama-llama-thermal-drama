import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isPublicAddress } from './isPublicAddress.ts';

test('public IPv4 addresses count as public', () => {
  for (const address of ['104.16.4.34', '140.82.112.3', '151.101.0.223']) {
    assert.equal(isPublicAddress(address), true, address);
  }
});

test("private, reserved and IPv6 addresses don't", () => {
  for (const address of [
    '127.0.0.1',
    '0.0.0.0',
    '10.0.0.1',
    '172.17.0.1',
    '192.168.65.254',
    '169.254.169.254',
    '100.64.0.1',
    '224.0.0.1',
    '255.255.255.255',
    '2606:4700::6810:434',
    '::1',
    '::ffff:127.0.0.1',
    'not an address',
  ]) {
    assert.equal(isPublicAddress(address), false, address);
  }
});
