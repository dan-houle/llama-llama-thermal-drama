import {
  stdTimeFunctions,
  type Level,
  type LoggerOptions,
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
    transport: {
      targets: [consoleTarget, fileTarget],
    },
  };
}
