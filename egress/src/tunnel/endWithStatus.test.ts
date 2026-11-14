import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import { text } from 'node:stream/consumers';
import { endWithStatus } from './endWithStatus.ts';

test('writes a whole HTTP response and ends the socket', async () => {
  const socket = new PassThrough();

  endWithStatus(socket, 502, 'could not connect to the site');

  assert.equal(
    await text(socket),
    'HTTP/1.1 502 Bad Gateway\r\n' +
      'content-type: text/plain\r\n' +
      'content-length: 42\r\n' +
      'connection: close\r\n' +
      '\r\n' +
      'ltd-egress: could not connect to the site\n',
  );
});
