import { Writable } from 'node:stream';
import { formatJsonLine } from './formatJsonLine.ts';
import { Logger } from './Logger.ts';
import type { LogLevel } from './types/LogLevel.ts';

// A Logger that keeps each line at level and above, parsed, for a test to read. It writes each line
// before the logging call returns.
export function buildCollectingLogger(level: LogLevel): {
  logger: Logger;
  lines: Record<string, unknown>[];
} {
  const lines: Record<string, unknown>[] = [];
  const stream = new Writable({
    write(chunk: Buffer, _encoding, callback) {
      lines.push(JSON.parse(chunk.toString()) as Record<string, unknown>);
      callback();
    },
  });
  const logger = new Logger({ destinations: [{ stream, level, format: formatJsonLine }] });
  return { logger, lines };
}
