import type { Writable } from 'node:stream';
import type { LogFormatter } from './LogFormatter.ts';
import type { LogLevel } from './LogLevel.ts';

// A stream, the lowest level written to it, and how its lines are written.
export type LogDestination = {
  stream: Writable;
  level: LogLevel;
  format: LogFormatter;
};
