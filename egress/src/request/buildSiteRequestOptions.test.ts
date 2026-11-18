import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildSiteRequestOptions } from './buildSiteRequestOptions.ts';

test("sends to the checked address by the host's name, always checking the site's certificate, without hop-by-hop or credential headers", () => {
  assert.deepEqual(
    buildSiteRequestOptions({
      connectHost: 'registry.npmjs.org',
      siteIpAddress: '104.16.4.34',
      method: 'GET',
      requestTarget: '/lodash?write=true',
      headers: {
        host: 'discord.com',
        connection: 'keep-alive',
        authorization: 'Bearer abc',
        cookie: 'session=abc',
        accept: 'application/json',
      },
    }),
    {
      host: '104.16.4.34',
      port: 443,
      servername: 'registry.npmjs.org',
      rejectUnauthorized: true,
      method: 'GET',
      path: '/lodash?write=true',
      headers: { accept: 'application/json', host: 'registry.npmjs.org' },
    },
  );
});

test('sends the length as the number Node read, without leading zeros', () => {
  for (const [sent, expected] of [
    ['010', '10'],
    ['0', '0'],
    ['000', '0'],
    ['4', '4'],
    ['18446744073709551615', '18446744073709551615'],
  ] as const) {
    const options = buildSiteRequestOptions({
      connectHost: 'github.com',
      siteIpAddress: '140.82.112.3',
      method: 'POST',
      requestTarget: '/',
      headers: { 'content-length': sent },
    });
    assert.deepEqual(options.headers, { host: 'github.com', 'content-length': expected }, sent);
  }
});

test("sends a chunked body chunked in lowercase, whatever the method and the client's spelling", () => {
  for (const method of ['GET', 'DELETE', 'POST']) {
    const options = buildSiteRequestOptions({
      connectHost: 'github.com',
      siteIpAddress: '140.82.112.3',
      method,
      requestTarget: '/',
      headers: { 'transfer-encoding': 'CHUNKED' },
    });
    assert.deepEqual(
      options.headers,
      { host: 'github.com', 'transfer-encoding': 'chunked' },
      method,
    );
  }
});

test('sends a chunked body without a length the client sent beside it', () => {
  const options = buildSiteRequestOptions({
    connectHost: 'github.com',
    siteIpAddress: '140.82.112.3',
    method: 'POST',
    requestTarget: '/',
    headers: { 'content-length': '4', 'transfer-encoding': 'chunked' },
  });
  assert.deepEqual(options.headers, { host: 'github.com', 'transfer-encoding': 'chunked' });
});

test('adds a Host header when the client sent none', () => {
  const options = buildSiteRequestOptions({
    connectHost: 'github.com',
    siteIpAddress: '140.82.112.3',
    method: 'POST',
    requestTarget: '/',
    headers: {},
  });
  assert.deepEqual(options.headers, { host: 'github.com' });
});
