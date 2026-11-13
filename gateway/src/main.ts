import { buildApp } from './buildApp.ts';
import { resolveConfig } from './config/resolveConfig.ts';
import { buildLoggerOptions } from './log/buildLoggerOptions.ts';

const config = resolveConfig(process.env);
const loggerOptions = buildLoggerOptions({
  logLevel: config.GATEWAY_LOG_LEVEL,
  logFile: config.GATEWAY_LOG_FILE,
});
const app = buildApp(config, { logger: loggerOptions });

// Closing the app ends open responses and lets the log flush before Node exits.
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

async function stop(signal: NodeJS.Signals): Promise<void> {
  app.log.info({ signal }, 'stopping');
  await app.close();
}
