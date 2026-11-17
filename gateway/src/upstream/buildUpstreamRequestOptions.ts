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
      // llama-server refuses a request that reaches its loopback address under a name other than
      // localhost or a loopback address, to stop DNS rebinding, and host may be such a name.
      host: `localhost:${port}`,
      authorization: `Bearer ${key}`,
      'content-type': 'application/json',
      'content-length': String(Buffer.byteLength(json)),
    },
    body: json,
  };
}
