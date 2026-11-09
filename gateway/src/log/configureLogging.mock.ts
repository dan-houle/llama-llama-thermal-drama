// A stand-in for configureLogging: LogTape sends every message under
// "gateway" here, at every level, instead of to the console and the log file.
import { setTimeout as sleep } from "node:timers/promises";
import { configure, reset, type LogRecord } from "@logtape/logtape";
import type { ExchangeRecord } from "./types/ExchangeRecord.ts";

export class MockLogging {
  readonly entries: LogRecord[] = [];

  async start(): Promise<void> {
    await configure({
      reset: true,
      sinks: { capture: this.capture },
      loggers: [
        { category: ["gateway"], sinks: ["capture"], lowestLevel: "trace" },
        { category: ["logtape", "meta"], lowestLevel: "warning" },
      ],
    });
  }

  async stop(): Promise<void> {
    await reset();
  }

  // The summary logged for request seq, above debug.
  async summaryFor(seq: number): Promise<LogRecord> {
    return await this.entryFor(seq, false);
  }

  // The whole record logged for request seq, at debug.
  async recordFor(seq: number): Promise<ExchangeRecord> {
    const entry = await this.entryFor(seq, true);
    return entry.properties as ExchangeRecord;
  }

  // It waits briefly, since a forwarded request is logged when its response
  // ends.
  private async entryFor(seq: number, atDebug: boolean): Promise<LogRecord> {
    const deadline = Date.now() + 5000;
    while (Date.now() <= deadline) {
      for (const entry of this.entries) {
        if (
          entry.properties["seq"] === seq &&
          (entry.level === "debug") === atDebug
        )
          return entry;
      }
      await sleep(10);
    }
    throw new Error(`nothing logged for request ${seq}`);
  }

  private readonly capture = (entry: LogRecord): void => {
    this.entries.push(entry);
  };
}
