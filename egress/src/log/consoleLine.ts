// A log record as one console line, e.g. "deny PUT registry.npmjs.org /x 403
// (method or path not allowed)".
import type { LogRecord } from './types/LogRecord.ts';

// Request fields are made printable, so they can't send escape codes to the
// terminal.
export function consoleLine(record: LogRecord): string {
  const where = record.host ?? record.connect ?? '-';
  const path = (record.path ?? '').slice(0, 120);
  let line =
    `${record.decision} ${record.method ?? '-'} ${printable(where)} ` +
    `${printable(path)} ${record.status ?? '---'}`;
  if (record.reason) line += ` (${record.reason})`;
  if (record.error) line += ` error: ${printable(record.error)}`;
  return line;
}

function printable(text: string): string {
  return text.replace(/[^\x20-\x7e]/g, '?');
}
