// The proxy's log: one JSON line per request in
// logs/egress/<run>/requests.jsonl, plus a console line.
import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { consoleLine } from "./consoleLine.ts";
import type { LogRecord } from "./types/LogRecord.ts";
import type { LogSink } from "./types/LogSink.ts";

export class RequestLog implements LogSink {
  readonly directory: string;
  private readonly path: string;

  constructor(logRoot: string, started: Date) {
    this.directory = join(logRoot, RequestLog.timestamp(started));
    this.path = join(this.directory, "requests.jsonl");
  }

  // The run directory is made with the first record, so an idle run leaves
  // nothing behind.
  write(record: LogRecord): void {
    try {
      mkdirSync(this.directory, { recursive: true });
      appendFileSync(this.path, JSON.stringify(record) + "\n");
    } catch (error) {
      console.error(
        `ltd-egress: could not write a log record: ${(error as Error).message}`,
      );
    }
    console.log(consoleLine(record));
  }

  // UTC as YYYYMMDD-HHMMSS, like the gateway's log directories.
  private static timestamp(d: Date): string {
    const parts = [
      d.getUTCFullYear(),
      d.getUTCMonth() + 1,
      d.getUTCDate(),
      d.getUTCHours(),
      d.getUTCMinutes(),
      d.getUTCSeconds(),
    ];
    const padded: string[] = [];
    for (const part of parts) padded.push(String(part).padStart(2, "0"));
    return `${padded.slice(0, 3).join("")}-${padded.slice(3).join("")}`;
  }
}
