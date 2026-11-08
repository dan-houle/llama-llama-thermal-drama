import type { LogRecord } from "./LogRecord.ts";

// write() never throws: a failed write is reported on the console, since the
// request's fate is already decided.
export interface LogSink {
  write(record: LogRecord): void;
}
