import type { Forwarding } from "./Forwarding.ts";

// Where GatewayServer sends an allowed request. It answers the client and
// logs the request.
export interface Upstream {
  forward(forwarding: Forwarding): void;
}
