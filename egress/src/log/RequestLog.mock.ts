// The proxy's log for tests, kept in memory.
import { setTimeout as sleep } from "node:timers/promises";
import type { LogRecord } from "./types/LogRecord.ts";
import type { LogSink } from "./types/LogSink.ts";

export class MockRequestLog implements LogSink {
  records: LogRecord[] = [];

  write(record: LogRecord): void {
    this.records.push(record);
  }

  last(): LogRecord | undefined {
    return this.records.at(-1);
  }

  // The record for path, or for a CONNECT when path is null. It waits briefly,
  // since an allowed request is logged when its response ends.
  async recordFor(path: string | null, method?: string): Promise<LogRecord> {
    const deadline = Date.now() + 5000;
    while (Date.now() <= deadline) {
      for (const record of this.records) {
        if (
          record.path === path &&
          (method === undefined || record.method === method)
        ) {
          return record;
        }
      }
      await sleep(10);
    }
    throw new Error(`no log record for ${path}`);
  }
}
