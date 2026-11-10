import { fileURLToPath } from "node:url";
import { stdTimeFunctions, type LoggerOptions } from "pino";
import type { Config } from "../config/ConfigSchema.ts";

// The repo's logs folder, from src/log/ here or dist/log/ once built. It's
// appended to and never rotated.
const logFile = fileURLToPath(
  new URL("../../../logs/gateway-v2/gateway.jsonl", import.meta.url),
);

// Pino options. stdout is pretty when it's a terminal, and JSON otherwise.
export function loggerOptions(config: Config, pretty: boolean): LoggerOptions {
  return {
    level: config.GATEWAY_LOG_LEVEL,
    base: null,
    timestamp: stdTimeFunctions.isoTime,
    // A net for the client's token and llama-server's key. It catches only
    // these exact paths, not either under another name or in a message.
    redact: [
      "authorization",
      '["x-api-key"]',
      "headers.authorization",
      'headers["x-api-key"]',
      "req.headers.authorization",
      'req.headers["x-api-key"]',
      "UPSTREAM_KEY",
      "config.UPSTREAM_KEY",
    ],
    transport: {
      targets: [
        pretty
          ? {
              target: import.meta.resolve("pino-pretty"),
              level: config.GATEWAY_LOG_LEVEL,
              options: {
                destination: 1,
                colorize: true,
                translateTime: "SYS:HH:MM:ss.l",
                ignore: "pid,hostname",
              },
            }
          : {
              target: "pino/file",
              level: config.GATEWAY_LOG_LEVEL,
              options: { destination: 1 },
            },
        {
          target: "pino/file",
          level: config.GATEWAY_LOG_LEVEL,
          options: { destination: logFile, mkdir: true },
        },
      ],
    },
  };
}
