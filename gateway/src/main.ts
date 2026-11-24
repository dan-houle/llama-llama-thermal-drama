import { once } from 'node:events';
import { createWriteStream, mkdirSync, openSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname } from 'node:path';
import { getRequestListener, RequestError } from '@hono/node-server';
import { formatConsoleLine } from 'ltd-logger/formatConsoleLine';
import { formatJsonLine } from 'ltd-logger/formatJsonLine';
import { redactKeys } from 'ltd-logger/redactKeys';
import { StreamLogger } from 'ltd-logger/StreamLogger';
import { buildApp } from './app/buildApp.ts';
import type { Config } from './config/ConfigSchema.ts';
import { resolveConfig } from './config/resolveConfig.ts';
import { errorMessage } from './util/errorMessage.ts';

// The logger's level and file come from the config, so this failure goes to stderr.
let config: Config;
try {
  config = resolveConfig(process.env);
} catch (err) {
  console.error(`ltd-gateway: ${errorMessage(err)}`);
  process.exit(1);
}

// Opened before the server starts, so a log file it can't write stops the gateway at once.
let logFileDescriptor: number;
try {
  mkdirSync(dirname(config.GATEWAY_LOG_FILE), { recursive: true });
  logFileDescriptor = openSync(config.GATEWAY_LOG_FILE, 'a');
} catch (err) {
  console.error(`ltd-gateway: cannot open GATEWAY_LOG_FILE: ${errorMessage(err)}`);
  process.exit(1);
}

const logger = new StreamLogger({
  destinations: [
    { stream: process.stdout, level: config.GATEWAY_LOG_LEVEL, format: formatConsoleLine },
    {
      stream: createWriteStream(config.GATEWAY_LOG_FILE, { fd: logFileDescriptor }),
      level: config.GATEWAY_LOG_LEVEL,
      format: formatJsonLine,
    },
  ],
  maxQueuedBytes: 4 * config.GATEWAY_MAX_BODY_MB * 1024 * 1024,
  sanitizeFields: (fields) =>
    redactKeys({ fields, keys: ['authorization', 'x-api-key', 'UPSTREAM_API_KEY'] }),
});

const app = buildApp({ config, logger });

const server = createServer(
  getRequestListener(app.fetch, {
    // A request node-server can't turn into a web Request, such as one whose Host isn't a valid URL
    // host, never reaches the app, so this is its only log line. Any other error is the app failing
    // to answer, such as its error handler throwing.
    errorHandler: (err) => {
      if (err instanceof RequestError) {
        logger.info({ err }, 'request refused before routing');
        return new Response(null, { status: 400 });
      }
      logger.error({ err }, 'request failed');
      return new Response(null, { status: 500 });
    },
  }),
);

process.once('SIGINT', stop);
process.once('SIGTERM', stop);

try {
  server.listen(config.GATEWAY_PORT, config.GATEWAY_HOST);
  await once(server, 'listening');
} catch (err) {
  logger.error({ err }, 'cannot listen');
  await logger.flush();
  process.exit(1);
}

logger.info({ host: config.GATEWAY_HOST, port: config.GATEWAY_PORT }, 'listening');

// Open responses end with the process, unlogged, so the line says how many connections were open.
function stop(signal: NodeJS.Signals): void {
  server.getConnections(async (_error, openConnections) => {
    logger.info({ signal, openConnections }, 'stopping');
    await logger.flush();
    process.exit(0);
  });
}
