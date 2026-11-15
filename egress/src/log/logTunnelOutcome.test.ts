import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pino } from 'pino';
import { logTunnelOutcome } from './logTunnelOutcome.ts';

test('writes the fields in a reader order, with pino keeping msg last', () => {
  const lines: Record<string, unknown>[] = [];
  const logger = pino(
    { base: null },
    {
      write: (line: string) => lines.push(JSON.parse(line) as Record<string, unknown>),
    },
  );

  // Every field set, though no single tunnel has them all.
  logTunnelOutcome(logger, {
    result: 'refused',
    connect: 'example.com:443',
    status: 403,
    reason: 'host not allowed',
    error: 'the client left',
    durationMs: 1,
  });

  assert.deepEqual(Object.keys(lines[0] ?? {}), [
    'level',
    'time',
    'connect',
    'status',
    'reason',
    'error',
    'durationMs',
    'msg',
  ]);
});
