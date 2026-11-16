import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withoutHopByHopHeaders } from './withoutHopByHopHeaders.ts';

test('drops hop-by-hop headers and keeps the rest', () => {
  assert.deepEqual(
    withoutHopByHopHeaders({
      connection: 'keep-alive',
      'keep-alive': 'timeout=5',
      'proxy-authenticate': 'Basic',
      'proxy-authorization': 'Basic abc',
      'proxy-connection': 'keep-alive',
      te: 'trailers',
      trailer: 'x-checksum',
      'transfer-encoding': 'chunked',
      upgrade: 'websocket',
      expect: '100-continue',
      accept: 'application/json',
      'user-agent': 'npm/11',
      'set-cookie': ['a=1', 'b=2'],
    }),
    {
      accept: 'application/json',
      'user-agent': 'npm/11',
      'set-cookie': ['a=1', 'b=2'],
    },
  );
});

test('drops the headers the Connection header names', () => {
  assert.deepEqual(
    withoutHopByHopHeaders({
      connection: 'close, X-Hop ,x-other',
      'x-hop': '1',
      'x-other': '2',
      a: '3',
    }),
    { a: '3' },
  );
});

test('leaves the headers it was given unchanged', () => {
  const headers = { connection: 'x-hop', 'x-hop': '1', a: '2' };
  withoutHopByHopHeaders(headers);
  assert.deepEqual(headers, { connection: 'x-hop', 'x-hop': '1', a: '2' });
});
