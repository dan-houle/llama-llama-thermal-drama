import type { LogLevel } from "@logtape/logtape";

export type LoggingOptions = {
  file: string; // the log file
  maxBytes: number; // its size before it rotates
  maxFiles: number; // how many old ones to keep
  level: LogLevel; // the lowest level logged
};
