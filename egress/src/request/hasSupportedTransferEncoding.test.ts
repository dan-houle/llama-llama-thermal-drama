import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hasSupportedTransferEncoding } from './hasSupportedTransferEncoding.ts';

test('supports only absent transfer encoding or one chunked coding', () => {
  for (const value of [undefined, 'chunked', 'CHUNKED', 'ChUnKeD', ' \tchunked\t ']) {
    assert.equal(hasSupportedTransferEncoding(value), true, String(value));
  }
  for (const value of [
    '',
    'gzip',
    'gzip, chunked',
    'deflate, chunked',
    'compress, chunked',
    'identity, chunked',
    'custom, chunked',
    'chunked, chunked',
    'chunked, gzip',
    'chunked;foo=bar',
    ',chunked',
    'chunked,',
    'chunked\n',
    'chunked\r\n',
    '\u00a0chunked',
  ]) {
    assert.equal(hasSupportedTransferEncoding(value), false, value);
  }
});
