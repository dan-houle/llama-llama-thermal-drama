import { test } from 'node:test';
import assert from 'node:assert/strict';
import { requestHasBody } from './requestHasBody.ts';

test('finds a body in a Transfer-Encoding, or a length above zero', () => {
  for (const headers of [
    { 'transfer-encoding': 'chunked' },
    { 'transfer-encoding': 'gzip, chunked' },
    { 'content-length': '1' },
    { 'content-length': '010' },
    { 'content-length': '18446744073709551615' },
  ]) {
    assert.equal(requestHasBody(headers), true, JSON.stringify(headers));
  }
});

test('finds none without either header, or with a length of zero', () => {
  for (const headers of [{}, { 'content-length': '0' }, { 'content-length': '000' }]) {
    assert.equal(requestHasBody(headers), false, JSON.stringify(headers));
  }
});
