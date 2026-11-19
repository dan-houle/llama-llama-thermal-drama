import { test } from 'node:test';
import assert from 'node:assert/strict';
import { siteFailureMessage } from './siteFailureMessage.ts';

test('says the client left, whatever else went wrong', () => {
  assert.equal(
    siteFailureMessage({
      clientLeft: true,
      siteIdleTimedOut: true,
      siteIdleTimeoutMs: 120_000,
      error: new Error('aborted'),
    }),
    'the client left',
  );
});

test('says the site was idle, with the limit, when the error is only an abort', () => {
  assert.equal(
    siteFailureMessage({
      clientLeft: false,
      siteIdleTimedOut: true,
      siteIdleTimeoutMs: 120_000,
      error: new Error('aborted'),
    }),
    'the connection to the site was idle for 120 s',
  );
});

test("gives the error's message otherwise", () => {
  assert.equal(
    siteFailureMessage({
      clientLeft: false,
      siteIdleTimedOut: false,
      siteIdleTimeoutMs: 120_000,
      error: new Error('connect ECONNREFUSED 104.16.4.34:443'),
    }),
    'connect ECONNREFUSED 104.16.4.34:443',
  );
});
