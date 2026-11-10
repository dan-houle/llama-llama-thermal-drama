import { buildApp } from "./buildApp.ts";
import { resolveConfig } from "./config/resolveConfig.ts";
import { loggerOptions } from "./log/loggerOptions.ts";

const config = resolveConfig(process.env);

const app = buildApp(config, {
  logger: loggerOptions(config, process.stdout.isTTY === true),
});

try {
  await app.listen({ port: app.config.GATEWAY_PORT });
} catch (err) {
  app.log.error(err);
  process.exit(1);
}
