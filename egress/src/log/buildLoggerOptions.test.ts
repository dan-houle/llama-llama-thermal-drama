import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pino } from 'pino';
import { buildLoggerOptions } from './buildLoggerOptions.ts';

test("redacts a record's credential headers, and keeps the rest", () => {
  const lines: Record<string, unknown>[] = [];
  const options = buildLoggerOptions({ level: 'info', file: 'unused.jsonl' });
  // The transport would write to stdout and the file. A stream that collects the lines takes its
  // place, and pino accepts only one of the two.
  delete options.transport;
  const logger = pino(options, {
    write: (line: string) => lines.push(JSON.parse(line) as Record<string, unknown>),
  });

  logger.warn(
    {
      headers: {
        authorization: ['Bearer secret-1'],
        'proxy-authorization': ['Basic secret-2'],
        cookie: ['session=secret-3', 'other=secret-4'],
        'x-api-key': ['secret-5'],
        accept: ['application/json'],
      },
    },
    'request refused',
  );

  assert.deepEqual(lines[0]?.['headers'], {
    authorization: '[Redacted]',
    'proxy-authorization': '[Redacted]',
    cookie: '[Redacted]',
    'x-api-key': '[Redacted]',
    accept: ['application/json'],
  });
  assert.ok(!JSON.stringify(lines).includes('secret'));
});
