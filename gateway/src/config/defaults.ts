import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Config } from "./types/Config.ts";

// Each setting's value when its variable isn't set. The client token has no
// default: it must be set. The log is in the repo's logs/, three levels up
// from this file.
export const DEFAULTS: Omit<Config, "clientToken"> = {
  listenHost: "127.0.0.1",
  listenPort: 9930,
  upstreamHost: "127.0.0.1",
  upstreamPort: 9931,
  fold: true,
  maxBodyMegabytes: 16,
  keyFile: join(homedir(), ".config/ltd/llama-api-key"),
  logFile: fileURLToPath(
    new URL("../../../logs/gateway/gateway.jsonl", import.meta.url),
  ),
  // At most 11 files of 100 MiB: the current one and ten old ones.
  logMaxMegabytes: 100,
  logMaxFiles: 10,
  logLevel: "info",
};
