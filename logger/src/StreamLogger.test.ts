import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Writable } from 'node:stream';
import { formatJsonLine } from './formatJsonLine.ts';
import { StreamLogger } from './StreamLogger.ts';
import type { LogRecord } from './types/LogRecord.ts';

const maxQueuedBytes = 1024 * 1024;

// Keeps each line; calls back after delayMs, or never when stuck. Skips flush()'s empty chunk.
function collector({ delayMs = 0, stuck = false } = {}) {
  const lines: Record<string, unknown>[] = [];
  const stream = new Writable({
    write(chunk: Buffer, _encoding, callback) {
      if (chunk.length > 0) {
        lines.push(JSON.parse(chunk.toString()) as Record<string, unknown>);
      }
      if (stuck) {
        return;
      }
      if (delayMs > 0) {
        setTimeout(callback, delayMs);
      } else {
        callback();
      }
    },
  });
  return { stream, lines };
}

test("gives each destination's formatter the record, and writes the line it returns", () => {
  const { stream, lines } = collector();
  const records: LogRecord[] = [];
  const logger = new StreamLogger({
    destinations: [
      {
        stream,
        level: 'info',
        format: (record) => {
          records.push(record);
          return formatJsonLine(record);
        },
      },
    ],
    maxQueuedBytes,
  });

  logger.warn({ method: 'GET', reason: 'host not allowed' }, 'tunnel refused');

  assert.equal(records.length, 1);
  assert.equal(records[0]?.level, 'warn');
  assert.ok(records[0]?.time instanceof Date);
  assert.equal(records[0]?.message, 'tunnel refused');
  assert.deepEqual(records[0]?.fields, { method: 'GET', reason: 'host not allowed' });
  assert.equal(lines[0]?.['msg'], 'tunnel refused');
});

test('leaves out lines below its level', () => {
  const { stream, lines } = collector();
  const logger = new StreamLogger({
    destinations: [{ stream, level: 'warn', format: formatJsonLine }],
    maxQueuedBytes,
  });

  logger.trace({}, 'site request error');
  logger.debug({}, 'unused');
  logger.info({}, 'request completed');
  logger.warn({}, 'request refused');
  logger.error({}, 'request handler failed');
  logger.fatal({}, 'cannot listen');

  assert.deepEqual(
    lines.map((line) => [line['level'], line['msg']]),
    [
      [40, 'request refused'],
      [50, 'request handler failed'],
      [60, 'cannot listen'],
    ],
  );
});

test('writes each line to every destination whose level it meets', () => {
  const file = collector();
  const stdout = collector();
  const logger = new StreamLogger({
    destinations: [
      { stream: file.stream, level: 'trace', format: formatJsonLine },
      { stream: stdout.stream, level: 'warn', format: formatJsonLine },
    ],
    maxQueuedBytes,
  });

  logger.trace({}, 'site request error');
  logger.info({}, 'request completed');
  logger.warn({}, 'request refused');

  assert.deepEqual(
    file.lines.map((line) => line['msg']),
    ['site request error', 'request completed', 'request refused'],
  );
  assert.deepEqual(stdout.lines, file.lines.slice(2));
});

test('sanitizes the fields once they are plain data, before any formatter sees them', () => {
  const { stream, lines } = collector();
  const seen: Record<string, unknown>[] = [];
  const logger = new StreamLogger({
    destinations: [{ stream, level: 'info', format: formatJsonLine }],
    maxQueuedBytes,
    sanitizeFields: (fields) => {
      seen.push(fields);
      return { ...fields, token: '[Redacted]' };
    },
  });

  logger.error({ token: 'secret', err: new Error('boom') }, 'request handler failed');

  // The error arrives described, so the sanitizer walks plain data.
  assert.equal((seen[0]?.['err'] as Record<string, unknown>)['message'], 'boom');
  assert.ok(!(seen[0]?.['err'] instanceof Error));
  assert.equal(lines[0]?.['token'], '[Redacted]');
});

test('formats every line before writing any, so a formatter that throws leaves none written', () => {
  const first = collector();
  const second = collector();
  const logger = new StreamLogger({
    destinations: [
      { stream: first.stream, level: 'info', format: formatJsonLine },
      {
        stream: second.stream,
        level: 'info',
        format: () => {
          throw new Error('formatter failed');
        },
      },
    ],
    maxQueuedBytes,
  });

  assert.throws(() => logger.info({}, 'listening'), /formatter failed/);
  assert.equal(first.lines.length, 0);
});

test(
  'flush resolves once every destination has written each line before it',
  { timeout: 5000 },
  async () => {
    const written: string[] = [];
    const slow = new Writable({
      write(chunk: Buffer, _encoding, callback) {
        setTimeout(() => {
          written.push(chunk.toString());
          callback();
        }, 20);
      },
    });
    const logger = new StreamLogger({
      destinations: [
        { stream: slow, level: 'info', format: formatJsonLine },
        { stream: collector().stream, level: 'info', format: formatJsonLine },
      ],
      maxQueuedBytes,
    });

    logger.info({}, 'request completed');
    logger.info({}, 'tunnel closed');
    await logger.flush();

    assert.equal(written.filter((chunk) => chunk.length > 0).length, 2);
  },
);

test('throws once a destination has more than maxQueuedBytes queued, and gives the line to none', () => {
  const stuck = collector({ stuck: true });
  const healthy = collector();
  const logger = new StreamLogger({
    destinations: [
      { stream: healthy.stream, level: 'trace', format: formatJsonLine },
      { stream: stuck.stream, level: 'info', format: formatJsonLine },
    ],
    maxQueuedBytes,
  });
  logger.info({}, 'request completed');
  // Fills the stuck stream's queue to the cap in one buffer, without lines that size to build.
  stuck.stream.write(Buffer.alloc(maxQueuedBytes - stuck.stream.writableLength));
  logger.info({}, 'request completed');

  assert.throws(() => logger.info({}, 'request completed'), /over 1 MiB queued/);
  assert.equal(healthy.lines.length, 2);
  // Below the stuck destination's level, so it skips that one.
  logger.trace({}, 'site request error');
  assert.equal(healthy.lines.length, 3);
});

test("leaves a destination's errors unhandled, so a failed write crashes the process", () => {
  const { stream } = collector();
  const logger = new StreamLogger({
    destinations: [{ stream, level: 'info', format: formatJsonLine }],
    maxQueuedBytes,
  });

  logger.info({}, 'listening');

  assert.equal(stream.listenerCount('error'), 0);
});
