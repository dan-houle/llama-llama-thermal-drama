import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withoutCredentialHeaders } from './withoutCredentialHeaders.ts';

test('drops credential headers and keeps the rest', () => {
  assert.deepEqual(
    withoutCredentialHeaders({
      authorization: 'Bearer abc',
      'proxy-authorization': 'Basic abc',
      cookie: 'session=abc',
      'x-api-key': 'abc',
      accept: 'application/json',
      'user-agent': 'npm/11',
    }),
    {
      accept: 'application/json',
      'user-agent': 'npm/11',
    },
  );
});
