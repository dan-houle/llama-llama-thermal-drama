import { test } from 'node:test';
import assert from 'node:assert/strict';
import { requestRefusal } from './requestRefusal.ts';

const allowed = {
  connectHost: 'registry.npmjs.org',
  sni: 'registry.npmjs.org',
  target: '/lodash?write=true',
  hostHeaders: ['registry.npmjs.org'],
  upgrade: false,
};

test('allows a request whose names are all the CONNECT host', () => {
  assert.equal(requestRefusal(allowed), null);
});

test('allows the default port in the Host header', () => {
  assert.equal(requestRefusal({ ...allowed, hostHeaders: ['registry.npmjs.org:443'] }), null);
});

test('refuses an SNI other than the CONNECT host, or none', () => {
  for (const sni of [
    'discord.com',
    'Registry.npmjs.org',
    'registry.npmjs.org.',
    'evil.registry.npmjs.org',
    undefined,
  ]) {
    assert.equal(requestRefusal({ ...allowed, sni }), "SNI doesn't match the tunnel", String(sni));
  }
});

test('refuses a request line that is not a plain path', () => {
  for (const target of [
    'https://discord.com/',
    'https://registry.npmjs.org/lodash',
    'http://registry.npmjs.org/lodash',
    'registry.npmjs.org:443',
    '*',
    '',
  ]) {
    assert.equal(
      requestRefusal({ ...allowed, target }),
      'request line must be a plain path',
      JSON.stringify(target),
    );
  }
});

test('refuses no Host header, or more than one', () => {
  for (const hostHeaders of [
    [],
    ['registry.npmjs.org', 'registry.npmjs.org'],
    ['registry.npmjs.org', 'discord.com'],
  ]) {
    assert.equal(
      requestRefusal({ ...allowed, hostHeaders }),
      'needs exactly one Host header',
      JSON.stringify(hostHeaders),
    );
  }
});

test('refuses a Host other than the CONNECT host', () => {
  for (const hostHeader of [
    'discord.com',
    'Registry.npmjs.org',
    'registry.npmjs.org.',
    'registry.npmjs.org:8443',
    'registry.npmjs.org:',
    'registry.npmjs.org.evil.example',
    '',
  ]) {
    assert.equal(
      requestRefusal({ ...allowed, hostHeaders: [hostHeader] }),
      "Host doesn't match the tunnel",
      JSON.stringify(hostHeader),
    );
  }
});

test('refuses an upgrade', () => {
  assert.equal(requestRefusal({ ...allowed, upgrade: true }), 'upgrades not allowed');
});
