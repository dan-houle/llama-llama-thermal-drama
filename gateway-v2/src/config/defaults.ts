import type { Config } from "./ConfigSchema.ts";

export const defaults: Config = {
  GATEWAY_PORT: 9929,
  UPSTREAM_PORT: 9931,
  GATEWAY_REWRITE_SYSTEM_MESSAGES: true,
  GATEWAY_LOG_LEVEL: "info",
};
