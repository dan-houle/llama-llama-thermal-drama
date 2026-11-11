import { fileURLToPath } from "node:url";
import {
  stdTimeFunctions,
  type LoggerOptions,
  type Level,
  type TransportTargetOptions,
} from "pino";

// The repo's logs folder, from src/log/ here or dist/log/ once built. It's appended to and never
// rotated.
const logFile = fileURLToPath(
  new URL("../../../logs/gateway/gateway.jsonl", import.meta.url),
);

// Pino options: every line to the log file as JSON, and to stdout through pino-pretty, colored only
// on a terminal.
export function buildLoggerOptions(options: {
  logLevel: Level;
  colorize: boolean;
}): LoggerOptions {
  const { logLevel: level, colorize } = options;

  const fileTarget: TransportTargetOptions = {
    target: "pino/file",
    level,
    options: { destination: logFile, mkdir: true },
  };

  // Without the request bodies, which would otherwise reach Docker's own logs too.
  const consoleTarget: TransportTargetOptions = {
    target: import.meta.resolve("pino-pretty"),
    level,
    options: {
      destination: 1,
      colorize,
      translateTime: "SYS:HH:MM:ss.l",
      ignore: "clientRequestBody,upstreamRequestBody",
    },
  };

  return {
    level,
    timestamp: stdTimeFunctions.isoTime,
    // remove pid and hostname
    base: null,
    // A safety net for the client's token and llama-server's key. It catches only these exact
    // paths, not either under another name or in a message.
    redact: [
      "authorization",
      '["x-api-key"]',
      "headers.authorization",
      'headers["x-api-key"]',
      "req.headers.authorization",
      'req.headers["x-api-key"]',
      "UPSTREAM_API_KEY",
      "config.UPSTREAM_API_KEY",
    ],
    transport: {
      targets: [consoleTarget, fileTarget],
    },
  };
}
