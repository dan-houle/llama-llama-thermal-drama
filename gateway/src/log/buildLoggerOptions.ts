import {
  stdTimeFunctions,
  type LoggerOptions,
  type Level,
  type TransportTargetOptions,
} from 'pino';

// Pino options: every line as JSON to the log file and to stdout.
export function buildLoggerOptions(options: { logLevel: Level; logFile: string }): LoggerOptions {
  const { logLevel: level, logFile } = options;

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
      targets: [consoleTarget, fileTarget],
    },
  };
}
