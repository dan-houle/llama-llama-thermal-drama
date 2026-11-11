import { readFileSync } from 'node:fs';
import { resolveConfig } from './config/resolveConfig.ts';
import type { AppConfig } from './config/types/AppConfig.ts';
import { buildLoggerOptions } from './log/buildLoggerOptions.ts';
import { buildApp } from './buildApp.ts';

// configs
const config = resolveConfig(process.env);
const upstreamKey = readFileSync(config.UPSTREAM_KEY_FILE, 'utf8').trim();
const appConfig: AppConfig = { ...config, UPSTREAM_KEY: upstreamKey };
const isTTY: boolean = process.stdout.isTTY === true;
const loggerOptions = buildLoggerOptions({
  logLevel: config.GATEWAY_LOG_LEVEL,
  pretty: isTTY,
});

// build the app
const app = buildApp(appConfig, { logger: loggerOptions });

// start the app
try {
  await app.listen({ port: app.config.GATEWAY_PORT });
} catch (err) {
  app.log.error(err);
  process.exit(1);
}
