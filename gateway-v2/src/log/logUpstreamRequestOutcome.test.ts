import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pino } from 'pino';
import type { UpstreamRequestOutcome } from '../upstream/types/UpstreamRequestOutcome.ts';
import { logUpstreamRequestOutcome } from './logUpstreamRequestOutcome.ts';

// Logs one outcome and returns its line, with the level as its name.
function logLineFor(outcome: UpstreamRequestOutcome): Record<string, unknown> {
  const lines: Record<string, unknown>[] = [];
  const log = pino(
    { base: null, timestamp: false, formatters: { level: (label) => ({ level: label }) } },
    { write: (line: string) => lines.push(JSON.parse(line)) },
  );
  logUpstreamRequestOutcome(log, outcome);
  assert.equal(lines.length, 1);
  const [line] = lines;
  assert.ok(line);
  return line;
}

const answered = { upstreamFirstByteTime: 12.5, upstreamResponseTime: 40.25 };
const unanswered = { upstreamFirstByteTime: undefined, upstreamResponseTime: 40.25 };

const cases: { outcome: UpstreamRequestOutcome; level: string }[] = [
  { outcome: { result: 'completed', upstreamStatus: 200, ...answered }, level: 'info' },
  { outcome: { result: 'completed', upstreamStatus: 401, ...answered }, level: 'warn' },
  { outcome: { result: 'completed', upstreamStatus: 500, ...answered }, level: 'warn' },
  { outcome: { result: 'aborted', upstreamStatus: 200, ...answered }, level: 'info' },
  { outcome: { result: 'aborted', upstreamStatus: 500, ...answered }, level: 'warn' },
  { outcome: { result: 'aborted', upstreamStatus: undefined, ...unanswered }, level: 'info' },
  { outcome: { result: 'errored', upstreamStatus: 200, ...answered }, level: 'warn' },
  { outcome: { result: 'errored', upstreamStatus: undefined, ...unanswered }, level: 'warn' },
];

for (const { outcome, level } of cases) {
  test(`logs ${outcome.result} with status ${outcome.upstreamStatus ?? 'none'} at ${level}`, () => {
    const line = logLineFor(outcome);
    assert.equal(line['level'], level);
    assert.equal(line['msg'], `upstream request ${outcome.result}`);
  });
}

test('logs the status and times as fields, and the result only in the message', () => {
  assert.deepEqual(logLineFor({ result: 'completed', upstreamStatus: 200, ...answered }), {
    level: 'info',
    upstreamStatus: 200,
    upstreamFirstByteTime: 12.5,
    upstreamResponseTime: 40.25,
    msg: 'upstream request completed',
  });
});
