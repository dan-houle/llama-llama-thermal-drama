import { once } from 'node:events';
import { createServer } from 'node:http';
import { getRequestListener, RequestError } from '@hono/node-server';
import { pino } from 'pino';
import { buildApp } from './app/buildApp.ts';
import { resolveConfig } from './config/resolveConfig.ts';
import { buildLoggerOptions } from './log/buildLoggerOptions.ts';

const config = resolveConfig(process.env);

const logger = pino(
  buildLoggerOptions({
    logLevel: config.GATEWAY_LOG_LEVEL,
    logFile: config.GATEWAY_LOG_FILE,
  }),
);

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
  process.exit(1);
}

logger.info({ host: config.GATEWAY_HOST, port: config.GATEWAY_PORT }, 'listening');

// Closing the server and every connection ends open responses, so Node can exit, and pino flushes
// the log as it does.
function stop(signal: NodeJS.Signals): void {
  logger.info({ signal }, 'stopping');
  server.close();
  server.closeAllConnections();
}
