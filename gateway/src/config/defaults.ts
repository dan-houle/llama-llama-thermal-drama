import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Config } from "./types/Config.ts";

export const DEFAULTS: Omit<Config, "clientToken"> = {
  listenHost: "127.0.0.1",
  listenPort: 9930,
  upstreamHost: "127.0.0.1",
  upstreamPort: 9931,
  rewriteSystemMessages: true,
  maxBodyMegabytes: 16,
  keyFile: join(homedir(), ".config/ltd/llama-api-key"),
  // The repo's logs/, from both src/config/ and dist/config/.
  logFile: fileURLToPath(
    new URL("../../../logs/gateway/gateway.jsonl", import.meta.url),
  ),
  logMaxMegabytes: 100,
  // Rotated files kept, besides the current one.
  logMaxFiles: 10,
  logLevel: "info",
};
