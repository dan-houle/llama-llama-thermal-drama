import type { LogLevel } from "@logtape/logtape";

export type Config = {
  readonly listenHost: string;
  readonly listenPort: number;
  readonly upstreamHost: string;
  readonly upstreamPort: number;
  readonly rewriteSystemMessages: boolean;
  readonly maxBodyMegabytes: number;
  readonly clientToken: string;
  readonly upstreamKeyFile: string;
  readonly logFile: string;
  readonly logMaxMegabytes: number;
  readonly logRotatedFilesKept: number;
  readonly logLevel: LogLevel;
};
