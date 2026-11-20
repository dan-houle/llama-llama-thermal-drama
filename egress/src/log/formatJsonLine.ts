import { logLevelNumbers } from './logLevelNumbers.ts';
import type { LogRecord } from './types/LogRecord.ts';

// level as a number and time, the fields in order without undefined ones, then msg.
export function formatJsonLine({ level, time, message, fields }: LogRecord): string {
  const entry = {
    level: logLevelNumbers[level],
    time: time.toISOString(),
    ...fields,
    msg: message,
  };

  return JSON.stringify(entry) + '\n';
}
