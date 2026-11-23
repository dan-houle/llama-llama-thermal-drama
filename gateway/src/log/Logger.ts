import type { Writable } from 'node:stream';
import { logLevelNumbers } from './logLevelNumbers.ts';
import { toLoggable } from './toLoggable.ts';
import type { FieldSanitizer } from './types/FieldSanitizer.ts';
import type { LogDestination } from './types/LogDestination.ts';
import type { LoggerOptions } from './types/LoggerOptions.ts';
import type { LogLevel } from './types/LogLevel.ts';
import type { LogRecord } from './types/LogRecord.ts';

// Past this much queued, logging throws, so memory stays bounded and no line is dropped. At trace,
// a request logs its body twice, and GATEWAY_MAX_BODY_MB allows bodies of up to 100 MiB.
const MAX_QUEUED_BYTES = 256 * 1024 * 1024;

// Writes in the background. A stream's 'error' event is left unhandled, so a failed write crashes
// the process.
export class Logger {
  private readonly destinations: LogDestination[];
  private readonly sanitizeFields: FieldSanitizer = (fields) => fields;

  constructor({ destinations, sanitizeFields }: LoggerOptions) {
    this.destinations = destinations;

    if (sanitizeFields !== undefined) {
      this.sanitizeFields = sanitizeFields;
    }
  }

  trace(fields: Record<string, unknown>, message: string): void {
    this.log('trace', fields, message);
  }

  debug(fields: Record<string, unknown>, message: string): void {
    this.log('debug', fields, message);
  }

  info(fields: Record<string, unknown>, message: string): void {
    this.log('info', fields, message);
  }

  warn(fields: Record<string, unknown>, message: string): void {
    this.log('warn', fields, message);
  }

  error(fields: Record<string, unknown>, message: string): void {
    this.log('error', fields, message);
  }

  fatal(fields: Record<string, unknown>, message: string): void {
    this.log('fatal', fields, message);
  }

  private log(level: LogLevel, fields: Record<string, unknown>, message: string): void {
    const destinations = this.resolveDestinationsForLevel(level);

    if (destinations.length === 0) {
      return;
    }

    // Checked before any write, so each stream gets the line or none does.
    if (destinations.some((destination) => destination.stream.writableLength > MAX_QUEUED_BYTES)) {
      throw new Error(`a log destination has over ${MAX_QUEUED_BYTES / 1024 / 1024} MiB queued`);
    }

    const record = this.buildLogRecord(level, fields, message);

    // All formatted first, so a formatter that throws leaves every stream without the line.
    const writes = destinations.map((destination) => ({
      stream: destination.stream,
      line: destination.format(record),
    }));

    for (const { stream, line } of writes) {
      stream.write(line);
    }
  }

  private resolveDestinationsForLevel(level: LogLevel): LogDestination[] {
    return this.destinations.filter(
      (destination) => logLevelNumbers[level] >= logLevelNumbers[destination.level],
    );
  }

  private buildLogRecord(
    level: LogLevel,
    fields: Record<string, unknown>,
    message: string,
  ): LogRecord {
    const loggable = toLoggable(fields);
    const sanitized = this.sanitizeFields(loggable);

    return {
      level,
      time: new Date(),
      message,
      fields: sanitized,
    };
  }

  // Await before process.exit, which drops queued lines.
  async flush(): Promise<void> {
    const flushes = this.destinations.map((destination) => flushStream(destination.stream));
    await Promise.all(flushes);
  }
}

// A stream writes in order, so an empty write calls back once every earlier line is written.
function flushStream(stream: Writable): Promise<void> {
  return new Promise((resolve, reject) => {
    stream.write('', (error) => {
      if (error) {
        reject(error);
      } else {
        resolve();
      }
    });
  });
}
