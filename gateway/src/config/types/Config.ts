import type { LogLevel } from "@logtape/logtape";

// The gateway's configuration: defaults.ts, overridden by the environment
// variable named beside each field.
export type Config = {
  listenHost: string; // GATEWAY_HOST: the address to listen on
  listenPort: number; // GATEWAY_PORT: the port to listen on
  upstreamHost: string; // UPSTREAM_HOST: llama-server's host
  upstreamPort: number; // UPSTREAM_PORT: llama-server's port
  fold: boolean; // GATEWAY_FOLD_SYSTEM: 0 forwards system messages unchanged
  clientToken: string; // GATEWAY_CLIENT_TOKEN: what clients send; required
  keyFile: string; // GATEWAY_KEY_FILE: the file holding llama-server's key
  logFile: string; // GATEWAY_LOG_FILE: the log file
  logMaxMegabytes: number; // GATEWAY_LOG_MAX_MB: its size before it rotates
  logMaxFiles: number; // GATEWAY_LOG_MAX_FILES: how many old ones to keep
  logLevel: LogLevel; // GATEWAY_LOG_LEVEL: the lowest level logged
};
