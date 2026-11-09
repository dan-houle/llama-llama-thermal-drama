import type { Upstream } from "./Upstream.ts";

export type GatewayServerOptions = {
  readonly clientToken: string;
  readonly rewriteSystemMessages: boolean;
  readonly maxBodyBytes: number;
  readonly upstream: Upstream;
};
