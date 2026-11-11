import { dispose, getLogger } from "@logtape/logtape";
import { readConfig } from "./config/readConfig.ts";
import { readUpstreamKey } from "./config/readUpstreamKey.ts";
import type { Config } from "./config/types/Config.ts";
import { configureLogging } from "./log/configureLogging.ts";
import { errorMessage } from "./log/errorMessage.ts";
import { GatewayServer } from "./server/GatewayServer.ts";

let config: Config;
let upstreamKey: string;
try {
  config = readConfig(process.env);
  upstreamKey = readUpstreamKey(config.upstreamKeyFile);
  await configureLogging({
    file: config.logFile,
    maxBytes: config.logMaxMegabytes * 1024 * 1024,
    rotatedFilesKept: config.logRotatedFilesKept,
    level: config.logLevel,
  });
} catch (err) {
  console.error(`gateway: ${errorMessage(err)}`);
  process.exit(1);
}
const logger = getLogger(["gateway"]);
const server = new GatewayServer({
  clientToken: config.clientToken,
  rewriteSystemMessages: config.rewriteSystemMessages,
  maxBodyBytes: config.maxBodyMegabytes * 1024 * 1024,
  upstream: {
    host: config.upstreamHost,
    port: config.upstreamPort,
    key: upstreamKey,
  },
});
process.once("SIGTERM", shutdown);
process.once("SIGINT", shutdown);

const listen = `${config.listenHost}:${config.listenPort}`;
try {
  await server.listen(config.listenPort, config.listenHost);
} catch (err) {
  logger.fatal("cannot listen on {listen}: {error}", {
    listen,
    error: errorMessage(err),
  });
  await dispose();
  process.exit(1);
}
logger.info(
  "{listen} -> {upstream}, system message rewrite {rewrite}, logging {logLevel} to {file}",
  {
    listen,
    upstream: `${config.upstreamHost}:${config.upstreamPort}`,
    rewrite: config.rewriteSystemMessages ? "on" : "off",
    logLevel: config.logLevel,
    file: config.logFile,
  },
);

async function shutdown(): Promise<void> {
  logger.info("stopping");
  await server.close();
  await dispose();
  process.exit(0);
}
