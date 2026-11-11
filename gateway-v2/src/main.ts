import { readFileSync } from 'node:fs';
import { buildApp } from './buildApp.ts';
import { resolveConfig } from './config/resolveConfig.ts';
import type { AppConfig } from './config/types/AppConfig.ts';
import { buildLoggerOptions } from './log/buildLoggerOptions.ts';

const config = resolveConfig(process.env);
const upstreamKey = readFileSync(config.UPSTREAM_KEY_FILE, 'utf8').trim();
const appConfig: AppConfig = { ...config, UPSTREAM_KEY: upstreamKey };
const isTTY: boolean = process.stdout.isTTY === true;
const loggerOptions = buildLoggerOptions({
  logLevel: config.GATEWAY_LOG_LEVEL,
  pretty: isTTY,
});
const app = buildApp(appConfig, { logger: loggerOptions });

process.once('SIGINT', stop);
process.once('SIGTERM', stop);

try {
  await app.listen({ port: app.config.GATEWAY_PORT });
} catch (err) {
  app.log.error(err);
  process.exit(1);
}

// Without this, a signal would kill the process before open responses ended and the log flushed.
async function stop(signal: NodeJS.Signals): Promise<void> {
  app.log.info({ signal }, 'stopping');
  await app.close();
}
