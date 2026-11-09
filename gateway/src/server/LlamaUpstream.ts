import { ForwardedRequest } from "./ForwardedRequest.ts";
import type { Forwarding } from "./types/Forwarding.ts";
import type { LlamaUpstreamOptions } from "./types/LlamaUpstreamOptions.ts";
import type { Upstream } from "./types/Upstream.ts";

// llama-server, as GatewayServer's upstream: each request goes as a
// ForwardedRequest.
export class LlamaUpstream implements Upstream {
  private readonly options: LlamaUpstreamOptions;

  constructor(options: LlamaUpstreamOptions) {
    this.options = options;
  }

  forward(forwarding: Forwarding): void {
    new ForwardedRequest(forwarding, this.options).send();
  }
}
