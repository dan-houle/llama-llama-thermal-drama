import type { Upstream } from "./Upstream.ts";

export type GatewayServerOptions = {
  readonly clientToken: string;
  readonly fold: boolean;
  readonly maxBodyBytes: number;
  readonly upstream: Upstream;
};
