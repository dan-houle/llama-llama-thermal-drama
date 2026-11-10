import { buildApp } from "./buildApp.ts";
import { resolveConfig } from "./config/resolveConfig.ts";

const config = resolveConfig(process.env);

const app = buildApp(config, {
  logger: { level: config.GATEWAY_LOG_LEVEL },
});

try {
  await app.listen({ port: app.config.GATEWAY_PORT });
} catch (err) {
  app.log.error(err);
  process.exit(1);
}
