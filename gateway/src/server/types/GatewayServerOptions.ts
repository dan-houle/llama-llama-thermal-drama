import type { Upstream } from "./Upstream.ts";

export type GatewayServerOptions = {
  clientToken: string; // the placeholder clients must send
  fold: boolean; // whether the fold rule is on
  upstream: Upstream;
};
