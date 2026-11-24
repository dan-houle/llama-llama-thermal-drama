import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatJsonLine } from './formatJsonLine.ts';

test('writes level as a number and time, the fields in order without undefined ones, then msg', () => {
  const line = formatJsonLine({
    level: 'warn',
    time: new Date('2026-11-19T07:00:54.863Z'),
    message: 'tunnel refused',
    fields: { connect: 'example.com:443', status: 403, error: undefined },
  });

  assert.equal(
    line,
    '{"level":40,"time":"2026-11-19T07:00:54.863Z","connect":"example.com:443","status":403,' +
      '"msg":"tunnel refused"}\n',
  );
});
