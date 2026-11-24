import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatConsoleLine } from './formatConsoleLine.ts';

const time = new Date('2026-11-19T07:00:54.863Z');

test('writes the time, level and message, then each plain field as key=value', () => {
  const line = formatConsoleLine({
    level: 'warn',
    time,
    message: 'request refused',
    fields: {
      method: 'GET',
      host: 'registry.npmjs.org',
      path: '/-/npm/v1/security/audits?x=1',
      status: 403,
      reason: 'method or path not allowed',
      sampled: true,
    },
  });

  assert.equal(
    line,
    '2026-11-19T07:00:54.863Z WARN  request refused method=GET host=registry.npmjs.org ' +
      'path="/-/npm/v1/security/audits?x=1" status=403 reason="method or path not allowed" ' +
      'sampled=true\n',
  );
});

test('leaves out fields that hold an object, an array, null or undefined', () => {
  const line = formatConsoleLine({
    level: 'error',
    time,
    message: 'request handler failed',
    fields: {
      method: 'GET',
      headers: { accept: ['*/*'] },
      body: { size: 3, text: 'abc' },
      err: { type: 'Error', message: 'boom' },
      tags: ['a'],
      nothing: null,
      error: undefined,
    },
  });

  assert.equal(line, '2026-11-19T07:00:54.863Z ERROR request handler failed method=GET\n');
});

test('writes a plain word as is, and quotes one with a space, quote, backslash or equals sign', () => {
  const line = formatConsoleLine({
    level: 'info',
    time,
    message: 'listening',
    fields: { a: 'plain', b: 'two words', c: 'say "hi"', d: 'back\\slash', e: 'x=1', f: '' },
  });

  assert.equal(
    line,
    '2026-11-19T07:00:54.863Z INFO  listening a=plain b="two words" c="say \\"hi\\"" ' +
      'd="back\\\\slash" e="x=1" f=""\n',
  );
});

test("escapes control characters, so a value can't drive the terminal or split the line", () => {
  const line = formatConsoleLine({
    level: 'trace',
    time,
    message: 'site request error',
    // An escape sequence, a C1 control that some terminals read as one, and a line separator.
    fields: { path: '/\u001b[2J', host: 'a\u009bb', note: 'one\u2028two' },
  });

  assert.equal(
    line,
    '2026-11-19T07:00:54.863Z TRACE site request error path="/\\u001b[2J" host="a\\u009bb" ' +
      'note="one\\u2028two"\n',
  );
  assert.equal(line.indexOf('\n'), line.length - 1);
});
