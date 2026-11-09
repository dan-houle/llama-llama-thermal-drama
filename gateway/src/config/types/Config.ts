import type { LogLevel } from "@logtape/logtape";

// The gateway's configuration: defaults.ts, overridden by the environment
// variable named beside each field.
export type Config = {
  readonly listenHost: string; // GATEWAY_HOST: the address to listen on
  readonly listenPort: number; // GATEWAY_PORT: the port to listen on
  readonly upstreamHost: string; // UPSTREAM_HOST: llama-server's host
  readonly upstreamPort: number; // UPSTREAM_PORT: llama-server's port
  readonly fold: boolean; // GATEWAY_FOLD_SYSTEM: 0 forwards system messages unchanged
  readonly maxBodyMegabytes: number; // GATEWAY_MAX_BODY_MB: the largest body accepted
  readonly clientToken: string; // GATEWAY_CLIENT_TOKEN: what clients send; required
  readonly keyFile: string; // GATEWAY_KEY_FILE: the file holding llama-server's key
  readonly logFile: string; // GATEWAY_LOG_FILE: the log file
  readonly logMaxMegabytes: number; // GATEWAY_LOG_MAX_MB: its size before it rotates
  readonly logMaxFiles: number; // GATEWAY_LOG_MAX_FILES: how many old ones to keep
  readonly logLevel: LogLevel; // GATEWAY_LOG_LEVEL: the lowest level logged
};
