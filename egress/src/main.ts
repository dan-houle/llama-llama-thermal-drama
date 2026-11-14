import { once } from 'node:events';
import { pino } from 'pino';
import { resolveConfig } from './config/resolveConfig.ts';
import { buildLoggerOptions } from './log/buildLoggerOptions.ts';
import { buildProxyServer } from './server/buildProxyServer.ts';

const config = resolveConfig(process.env);
const loggerOptions = buildLoggerOptions({
  logLevel: config.EGRESS_LOG_LEVEL,
  logFile: config.EGRESS_LOG_FILE,
});
const logger = pino(loggerOptions);
const server = buildProxyServer({ logger });

process.once('SIGINT', stop);
process.once('SIGTERM', stop);

try {
  server.listen(config.EGRESS_PORT, config.EGRESS_HOST);
  await once(server, 'listening');
} catch (err) {
  logger.fatal({ err }, 'cannot listen');
  process.exit(1);
}
logger.info({ host: config.EGRESS_HOST, port: config.EGRESS_PORT }, 'listening');

// Open tunnels end with the process. pino writes out its log on exit.
function stop(signal: NodeJS.Signals): void {
  logger.info({ signal }, 'stopping');
  process.exit(0);
}
