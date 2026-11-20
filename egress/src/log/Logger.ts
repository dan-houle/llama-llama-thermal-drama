import type { Writable } from 'node:stream';
import { logLevelNumbers } from './logLevelNumbers.ts';
import { toLoggable } from './toLoggable.ts';
import type { FieldSanitizer } from './types/FieldSanitizer.ts';
import type { LogDestination } from './types/LogDestination.ts';
import type { LoggerOptions } from './types/LoggerOptions.ts';
import type { LogLevel } from './types/LogLevel.ts';
import type { LogRecord } from './types/LogRecord.ts';

// Lines queue past a stream's high-water mark. A destination with this much queued has stopped
// keeping up, so logging throws and stops the proxy: memory stays bounded and no line is dropped.
const MAX_QUEUED_BYTES = 16 * 1024 * 1024;

// Writes each record to every destination whose level it meets, as a line that destination
// formats, without waiting for it to be written. A stream's 'error' event is left unhandled, so a
// failed write crashes the proxy.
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

    // Checked before any stream gets the line, so each one gets it or none does.
    if (destinations.some((destination) => destination.stream.writableLength > MAX_QUEUED_BYTES)) {
      throw new Error(`a log destination has over ${MAX_QUEUED_BYTES / 1024 / 1024} MiB queued`);
    }

    const record = this.buildLogRecord(level, fields, message);

    // Formatted before any is written, so a formatter that throws leaves every stream without it.
    const writes = destinations.map((destination) => ({
      stream: destination.stream,
      line: destination.format(record),
    }));

    for (const { stream, line } of writes) {
      stream.write(line);
    }
  }

  // The destinations that take a record at this level.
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

  // Resolves once every stream has written each line logged before the call. Await it before
  // process.exit, which drops whatever is still queued.
  async flush(): Promise<void> {
    const flushes = this.destinations.map((destination) => flushStream(destination.stream));
    await Promise.all(flushes);
  }
}

// Resolves once the stream has written everything queued before the call. A stream writes in
// order, so an empty write calls back after every line before it.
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
