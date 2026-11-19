import { test } from 'node:test';
import assert from 'node:assert/strict';
import { connectRefusalReason } from './connectRefusalReason.ts';
import { exampleAllowlist } from './exampleAllowlist.mock.ts';

test('allows each listed host on port 443', () => {
  for (const host of [
    'registry.npmjs.org',
    'github.com',
    'raw.githubusercontent.com',
    'api.github.com',
  ]) {
    assert.equal(
      connectRefusalReason({
        parsedConnectTarget: { host, port: 443 },
        allowlist: exampleAllowlist,
      }),
      null,
      host,
    );
  }
});

test('refuses a listed host on any other port', () => {
  for (const port of [80, 22, 444, 8443]) {
    assert.equal(
      connectRefusalReason({
        parsedConnectTarget: { host: 'registry.npmjs.org', port },
        allowlist: exampleAllowlist,
      }),
      'port not allowed',
      String(port),
    );
  }
});

test('refuses any host not listed exactly', () => {
  for (const host of [
    'discord.com',
    'Registry.npmjs.org',
    'registry.npmjs.org.',
    'evil.registry.npmjs.org',
    'registry.npmjs.org.evil.example',
    'gist.github.com',
    'localhost',
    '127.0.0.1',
    '[::1]',
    '',
  ]) {
    assert.equal(
      connectRefusalReason({
        parsedConnectTarget: { host, port: 443 },
        allowlist: exampleAllowlist,
      }),
      'host not allowed',
      JSON.stringify(host),
    );
  }
});

test('checks the allowlist it is given', () => {
  const allowlist = new Map([['docs.example.com', []]]);
  assert.equal(
    connectRefusalReason({
      parsedConnectTarget: { host: 'docs.example.com', port: 443 },
      allowlist,
    }),
    null,
  );
  assert.equal(
    connectRefusalReason({
      parsedConnectTarget: { host: 'registry.npmjs.org', port: 443 },
      allowlist,
    }),
    'host not allowed',
  );
});
