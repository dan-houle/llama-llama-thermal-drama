import type { Upstream } from "./Upstream.ts";

export type GatewayServerOptions = {
  readonly clientToken: string; // the placeholder clients must send
  readonly fold: boolean; // whether the fold rule is on
  readonly maxBodyBytes: number; // the largest body read; a bigger one gets 413
  readonly upstream: Upstream;
};
