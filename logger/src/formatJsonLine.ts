import { logLevelNumbers } from './logLevelNumbers.ts';
import type { LogRecord } from './types/LogRecord.ts';

export function formatJsonLine({ level, time, message, fields }: LogRecord): string {
  const entry = {
    level: logLevelNumbers[level],
    time: time.toISOString(),
    ...fields,
    msg: message,
  };

  return JSON.stringify(entry) + '\n';
}
