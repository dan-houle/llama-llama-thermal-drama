import { test } from 'node:test';
import assert from 'node:assert/strict';
import { redactKeys } from './redactKeys.ts';

test('redacts the value of each key, at any depth, and keeps the rest', () => {
  const fields = {
    token: 'secret-1',
    headers: {
      authorization: ['Bearer secret-2'],
      cookie: ['session=secret-3', 'other=secret-4'],
      accept: ['application/json'],
    },
    site: [{ headers: { cookie: ['secret-5'] } }],
  };

  const redacted = redactKeys({ fields, keys: ['token', 'authorization', 'cookie'] });

  assert.equal(redacted['token'], '[Redacted]');
  assert.deepEqual(redacted['headers'], {
    authorization: '[Redacted]',
    cookie: '[Redacted]',
    accept: ['application/json'],
  });
  assert.deepEqual(redacted['site'], [{ headers: { cookie: '[Redacted]' } }]);
  assert.ok(!JSON.stringify(redacted).includes('secret'));
  // A copy: the fields still hold what was sent.
  assert.deepEqual(fields.headers.cookie, ['session=secret-3', 'other=secret-4']);
});

test('leaves a key that holds undefined as it is', () => {
  assert.deepEqual(redactKeys({ fields: { headers: { cookie: undefined } }, keys: ['cookie'] }), {
    headers: { cookie: undefined },
  });
});
