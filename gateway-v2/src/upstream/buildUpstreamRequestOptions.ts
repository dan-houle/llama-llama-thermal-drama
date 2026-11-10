import type { Upstream } from "./types/Upstream.ts";
import type { UpstreamRequestOptions } from "./types/UpstreamRequestOptions.ts";

// The request sent upstream in place of the client's: these headers and no
// others, and the body as JSON.
export function buildUpstreamRequestOptions({
  upstream,
  path,
  body,
}: {
  readonly upstream: Upstream;
  readonly path: string;
  readonly body: unknown;
}): UpstreamRequestOptions {
  const json = JSON.stringify(body);
  return {
    host: upstream.host,
    port: upstream.port,
    path,
    headers: {
      authorization: `Bearer ${upstream.key}`,
      "content-type": "application/json",
      "content-length": String(Buffer.byteLength(json)),
    },
    body: json,
  };
}
