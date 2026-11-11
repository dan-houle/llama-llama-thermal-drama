import { fileURLToPath } from 'node:url';
import {
  stdTimeFunctions,
  type LoggerOptions,
  type Level,
  type TransportTargetOptions,
} from 'pino';

// The repo's logs folder, from src/log/ here or dist/log/ once built. It's appended to and never
// rotated.
const logFile = fileURLToPath(new URL('../../../logs/gateway-v2/gateway.jsonl', import.meta.url));

// Pino options. stdout is pretty when it's a terminal, and JSON otherwise.
export function buildLoggerOptions(options: { logLevel: Level; pretty: boolean }): LoggerOptions {
  const { logLevel: level, pretty } = options;

  const fileTarget: TransportTargetOptions = {
    target: 'pino/file',
    level,
    options: { destination: logFile, mkdir: true },
  };

  const consoleTarget: TransportTargetOptions = {
    target: 'pino/file',
    level,
    options: { destination: 1 },
  };

  const prettyConsoleTarget: TransportTargetOptions = {
    target: import.meta.resolve('pino-pretty'),
    level,
    options: {
      destination: 1,
      colorize: true,
      translateTime: 'SYS:HH:MM:ss.l',
      ignore: 'clientRequestBody,upstreamRequestBody',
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
      'authorization',
      '["x-api-key"]',
      'headers.authorization',
      'headers["x-api-key"]',
      'req.headers.authorization',
      'req.headers["x-api-key"]',
      'UPSTREAM_API_KEY',
      'config.UPSTREAM_API_KEY',
    ],
    transport: {
      targets: [pretty ? prettyConsoleTarget : consoleTarget, fileTarget],
    },
  };
}
