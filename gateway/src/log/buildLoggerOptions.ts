import {
  stdTimeFunctions,
  type LoggerOptions,
  type Level,
  type TransportTargetOptions,
} from 'pino';

export function buildLoggerOptions({
  logLevel,
  logFile,
}: {
  logLevel: Level;
  logFile: string;
}): LoggerOptions {
  const fileTarget: TransportTargetOptions = {
    target: 'pino/file',
    level: logLevel,
    options: { destination: logFile, mkdir: true },
  };

  const consoleTarget: TransportTargetOptions = {
    target: 'pino/file',
    level: logLevel,
    options: { destination: 1 },
  };

  return {
    level: logLevel,
    timestamp: stdTimeFunctions.isoTime,
    // Leaves pid and hostname off each line.
    base: null,
    // A safety net for the client's token and llama-server's key, which catches only these exact
    // paths.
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
