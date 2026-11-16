import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { PassThrough } from 'node:stream';
import { sendProxyAnswerOnSocket } from './sendProxyAnswerOnSocket.ts';

// The timeout fails the test if the socket never closes, which would otherwise hang the run.
test('writes a whole HTTP response, then closes the socket', { timeout: 1000 }, async () => {
  // A stream that stays open once ended, as a socket does until both sides have closed.
  const socket = new PassThrough({ autoDestroy: false });
  let received = '';
  socket.on('data', (chunk: Buffer) => {
    received += String(chunk);
  });

  sendProxyAnswerOnSocket(socket, 502, 'could not connect to the site');
  await once(socket, 'close');

  assert.equal(
    received,
    'HTTP/1.1 502 Bad Gateway\r\n' +
      'content-type: text/plain\r\n' +
      'content-length: 42\r\n' +
      'connection: close\r\n' +
      '\r\n' +
      'ltd-egress: could not connect to the site\n',
  );
  assert.equal(socket.destroyed, true);
});
