import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isKnownHost } from './isKnownHost.ts';

test('knows localhost, 127.0.0.1 and ltd-gateway, on any port, in any case', () => {
  for (const host of [
    'localhost',
    'localhost:4283',
    '127.0.0.1',
    '127.0.0.1:4283',
    'ltd-gateway',
    'ltd-gateway:4283',
    'LocalHost:4283',
  ]) {
    assert.equal(isKnownHost(host), true, host);
  }
});

test('knows no other host, two hosts, or none', () => {
  for (const host of [
    'evil.example',
    'evil.example:4283',
    'localhost.evil.example',
    '127.0.0.1.evil.example:4283',
    'localhost.',
    '[::1]:4283',
    'ltd-gateway.evil.example:4283',
    'localhost, evil.example',
    'localhost:4283, evil.example:4283',
    'localhost:4283, localhost:4283',
    '',
    undefined,
  ]) {
    assert.equal(isKnownHost(host), false, String(host));
  }
});
