import type { LogLevel } from "@logtape/logtape";

export type LoggingOptions = {
  readonly file: string; // the log file
  readonly maxBytes: number; // its size before it rotates
  readonly maxFiles: number; // how many old ones to keep
  readonly level: LogLevel; // the lowest level logged
};
