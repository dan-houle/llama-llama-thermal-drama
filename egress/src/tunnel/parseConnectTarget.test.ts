import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseConnectTarget } from './parseConnectTarget.ts';

test('reads a host and port', () => {
  assert.deepEqual(parseConnectTarget('registry.npmjs.org:443'), {
    host: 'registry.npmjs.org',
    port: 443,
  });
  assert.deepEqual(parseConnectTarget('127.0.0.1:65535'), { host: '127.0.0.1', port: 65535 });
});

test('refuses a target without a host or a valid port', () => {
  for (const target of [
    '',
    'registry.npmjs.org',
    'registry.npmjs.org:',
    ':443',
    'registry.npmjs.org:0',
    'registry.npmjs.org:65536',
    'registry.npmjs.org:https',
    'registry.npmjs.org: 443',
    'registry.npmjs.org:+443',
    'registry.npmjs.org:4.5',
  ]) {
    assert.equal(parseConnectTarget(target), null, JSON.stringify(target));
  }
});
