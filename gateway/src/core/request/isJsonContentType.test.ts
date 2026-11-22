import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isJsonContentType } from './isJsonContentType.ts';

test('takes application/json, with any parameters, in any case', () => {
  for (const contentType of [
    'application/json',
    'application/json; charset=utf-8',
    'application/json;charset=UTF-8',
    'APPLICATION/JSON',
    ' application/json ',
  ]) {
    assert.equal(isJsonContentType(contentType), true, contentType);
  }
});

test('takes no other media type, or none', () => {
  for (const contentType of [
    undefined,
    '',
    'text/plain',
    'text/plain; application/json',
    'application/x-www-form-urlencoded',
    'multipart/form-data; boundary=x',
    'application/vnd.api+json',
    'application/jsonx',
  ]) {
    assert.equal(isJsonContentType(contentType), false, String(contentType));
  }
});
