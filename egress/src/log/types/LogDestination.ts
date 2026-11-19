import type { Writable } from 'node:stream';
import type { LogLevel } from './LogLevel.ts';

// A stream and the lowest level written to it.
export type LogDestination = {
  stream: Writable;
  level: LogLevel;
};
