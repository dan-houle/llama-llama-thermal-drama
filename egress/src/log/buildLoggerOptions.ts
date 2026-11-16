import {
  stdTimeFunctions,
  type Level,
  type LoggerOptions,
  type TransportTargetOptions,
} from 'pino';
import { credentialHeaders } from '../policy/credentialHeaders.ts';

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
    // A credential under another header name, or in a path, query or body, is logged as sent.
    redact: credentialHeaders.map((name) => `headers["${name}"]`),
    transport: {
      targets: [consoleTarget, fileTarget],
    },
  };
}
