import { test } from 'node:test';
import assert from 'node:assert/strict';
import { connectRefusalReason } from './connectRefusalReason.ts';

test('allows each listed host on port 443', () => {
  for (const host of [
    'registry.npmjs.org',
    'github.com',
    'raw.githubusercontent.com',
    'api.github.com',
  ]) {
    assert.equal(connectRefusalReason({ host, port: 443 }), null, host);
  }
});

test('refuses a listed host on any other port', () => {
  for (const port of [80, 22, 444, 8443]) {
    assert.equal(
      connectRefusalReason({ host: 'registry.npmjs.org', port }),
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
      connectRefusalReason({ host, port: 443 }),
      'host not allowed',
      JSON.stringify(host),
    );
  }
});
