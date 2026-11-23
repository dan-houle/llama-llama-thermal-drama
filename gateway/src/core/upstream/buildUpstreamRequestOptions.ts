import type { UpstreamRequest } from './types/UpstreamRequest.ts';
import type { UpstreamRequestOptions } from './types/UpstreamRequestOptions.ts';

export function buildUpstreamRequestOptions({
  host,
  port,
  key,
  method,
  path,
  body,
}: UpstreamRequest): UpstreamRequestOptions {
  const json = JSON.stringify(body);
  return {
    host,
    port,
    method,
    path,
    headers: {
      // llama-server refuses any Host but localhost or a loopback address, and host can be
      // host.docker.internal.
      host: `localhost:${port}`,
      authorization: `Bearer ${key}`,
      'content-type': 'application/json',
      'content-length': String(Buffer.byteLength(json)),
    },
    body: json,
  };
}
