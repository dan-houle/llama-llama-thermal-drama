import type { LogLevel } from "@logtape/logtape";

export type LoggingOptions = {
  readonly file: string;
  readonly maxBytes: number;
  readonly rotatedFilesKept: number;
  readonly level: LogLevel;
};
