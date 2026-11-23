import type { LogRecord } from './LogRecord.ts';

export type LogFormatter = (record: LogRecord) => string;
