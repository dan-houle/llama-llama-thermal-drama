import type { UpstreamRequest } from './types/UpstreamRequest.ts';
import type { UpstreamRequestOptions } from './types/UpstreamRequestOptions.ts';

export function buildUpstreamRequestOptions(
  upstreamRequest: UpstreamRequest,
): UpstreamRequestOptions {
  const { host, port, key, method, path, body } = upstreamRequest;
  const json = JSON.stringify(body);
  return {
    host,
    port,
    method,
    path,
    headers: {
      // llama-server refuses a Host other than localhost or a loopback address, and host may be
      // another name, such as host.docker.internal.
      host: `localhost:${port}`,
      authorization: `Bearer ${key}`,
      'content-type': 'application/json',
      'content-length': String(Buffer.byteLength(json)),
    },
    body: json,
  };
}
