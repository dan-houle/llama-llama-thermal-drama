// A stand-in for LlamaUpstream: it keeps each forwarding and answers 200, or
// throws when failing is set.
import type { Forwarding } from "./types/Forwarding.ts";
import type { Upstream } from "./types/Upstream.ts";

export class MockLlamaUpstream implements Upstream {
  readonly forwardings: Forwarding[] = [];
  failing = false;

  forward(forwarding: Forwarding): void {
    if (this.failing) throw new Error("boom");
    this.forwardings.push(forwarding);
    forwarding.res.writeHead(200, { "content-type": "text/plain" });
    forwarding.res.end("forwarded");
  }

  last(): Forwarding {
    const forwarding = this.forwardings.at(-1);
    if (forwarding === undefined) throw new Error("nothing was forwarded");
    return forwarding;
  }
}
