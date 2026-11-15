import {
  stdTimeFunctions,
  type Level,
  type LoggerOptions,
  type TransportTargetOptions,
} from 'pino';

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
    // No pid or hostname on each line.
    base: null,
    // Credential headers in a request's record or a plain-HTTP refusal's line. A credential under
    // another name, or in a path, query or body, is logged as sent (egress-requirements.md, L2).
    redact: [
      'headers.authorization',
      'headers["proxy-authorization"]',
      'headers.cookie',
      'headers["x-api-key"]',
    ],
    transport: {
      targets: [consoleTarget, fileTarget],
    },
  };
}
