// Starts the gateway: reads its configuration (src/config/) and
// llama-server's key, sets up logging, and listens. Anything that fails
// before it listens exits.
import { dispose, getLogger } from "@logtape/logtape";
import { readConfig } from "./config/readConfig.ts";
import { readServerKey } from "./config/readServerKey.ts";
import type { Config } from "./config/types/Config.ts";
import { configureLogging } from "./log/configureLogging.ts";
import { errorMessage } from "./log/errorMessage.ts";
import { GatewayServer } from "./server/GatewayServer.ts";
import { LlamaUpstream } from "./server/LlamaUpstream.ts";

// Logging is set up last, so these failures can only go to the console.
let config: Config;
let serverKey: string;
try {
  config = readConfig(process.env);
  serverKey = readServerKey(config.keyFile);
  await configureLogging({
    file: config.logFile,
    maxBytes: config.logMaxMegabytes * 1024 * 1024,
    maxFiles: config.logMaxFiles,
    level: config.logLevel,
  });
} catch (err) {
  console.error(`gateway: ${errorMessage(err)}`);
  process.exit(1);
}
const logger = getLogger(["gateway"]);
const upstream = new LlamaUpstream({
  host: config.upstreamHost,
  port: config.upstreamPort,
  serverKey,
});
const server = new GatewayServer({
  clientToken: config.clientToken,
  fold: config.fold,
  maxBodyBytes: config.maxBodyMegabytes * 1024 * 1024,
  upstream,
});
// Before anything is logged, so a stop at any point after this flushes.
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
  "{listen} -> {upstream}, fold {fold}, logging {logLevel} to {file}",
  {
    listen,
    upstream: `${config.upstreamHost}:${config.upstreamPort}`,
    fold: config.fold ? "on" : "off",
    logLevel: config.logLevel,
    file: config.logFile,
  },
);

// Ends open exchanges, each logging that the gateway stopped, then flushes
// the log, so stopping loses no record.
async function shutdown(): Promise<void> {
  logger.info("stopping");
  await server.close();
  await dispose();
  process.exit(0);
}
