import { buildApp } from './buildApp.ts';
import { resolveConfig } from './config/resolveConfig.ts';
import { buildLoggerOptions } from './log/buildLoggerOptions.ts';

const config = resolveConfig(process.env);
const isTTY: boolean = process.stdout.isTTY === true;
const loggerOptions = buildLoggerOptions({
  logLevel: config.GATEWAY_LOG_LEVEL,
  logFile: config.GATEWAY_LOG_FILE,
  pretty: isTTY,
});
const app = buildApp(config, { logger: loggerOptions });

process.once('SIGINT', stop);
process.once('SIGTERM', stop);

try {
  await app.listen({
    host: app.config.GATEWAY_HOST,
    port: app.config.GATEWAY_PORT,
  });
} catch (err) {
  app.log.error(err);
  process.exit(1);
}

// allow the log to flush before shutdown
async function stop(signal: NodeJS.Signals): Promise<void> {
  app.log.info({ signal }, 'stopping');
  await app.close();
}
