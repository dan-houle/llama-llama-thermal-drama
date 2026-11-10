import { readFileSync } from "node:fs";
import { buildApp } from "./buildApp.ts";
import { resolveConfig } from "./config/resolveConfig.ts";
import { loggerOptions } from "./log/loggerOptions.ts";

const config = resolveConfig(process.env);
const upstreamKey = readFileSync(config.UPSTREAM_KEY_FILE, "utf8").trim();

const app = buildApp(
  { ...config, UPSTREAM_KEY: upstreamKey },
  {
    logger: loggerOptions(config, process.stdout.isTTY === true),
  },
);

try {
  await app.listen({ port: app.config.GATEWAY_PORT });
} catch (err) {
  app.log.error(err);
  process.exit(1);
}
