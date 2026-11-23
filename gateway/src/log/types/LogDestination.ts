import type { Writable } from 'node:stream';
import type { LogFormatter } from './LogFormatter.ts';
import type { LogLevel } from './LogLevel.ts';

export type LogDestination = {
  stream: Writable;
  level: LogLevel;
  format: LogFormatter;
};
