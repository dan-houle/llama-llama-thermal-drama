import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pino } from 'pino';
import { logRequestOutcome } from './logRequestOutcome.ts';

test('writes the fields in a reader order, with pino keeping msg last', () => {
  const lines: Record<string, unknown>[] = [];
  const logger = pino(
    { base: null },
    {
      write: (line: string) => lines.push(JSON.parse(line) as Record<string, unknown>),
    },
  );

  // Every field set, though no single request has them all.
  logRequestOutcome(logger, {
    result: 'refused',
    method: 'PUT',
    host: 'registry.npmjs.org',
    path: '/some-package',
    status: 403,
    reason: 'method or path not allowed',
    error: 'the client left',
    durationMs: 3,
    responseBytes: 0,
    sni: 'registry.npmjs.org',
    address: '104.16.0.1',
    headers: { host: ['registry.npmjs.org'] },
    body: { size: 2, sha256: 'hash', truncated: false, text: '{}' },
  });

  assert.deepEqual(Object.keys(lines[0] ?? {}), [
    'level',
    'time',
    'method',
    'host',
    'path',
    'status',
    'reason',
    'error',
    'durationMs',
    'responseBytes',
    'sni',
    'address',
    'headers',
    'body',
    'msg',
  ]);
});
