import type { LogLevel } from './LogLevel.ts';

export type LogRecord = {
  level: LogLevel;
  time: Date;
  message: string;
  fields: Record<string, unknown>;
};
