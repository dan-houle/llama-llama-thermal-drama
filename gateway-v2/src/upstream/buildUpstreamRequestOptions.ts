import type { UpstreamRequest } from './types/UpstreamRequest.ts';
import type { UpstreamRequestOptions } from './types/UpstreamRequestOptions.ts';

// The request sent upstream in place of the client's: these headers and no
// others, and the body as JSON.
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
      authorization: `Bearer ${key}`,
      'content-type': 'application/json',
      'content-length': String(Buffer.byteLength(json)),
    },
    body: json,
  };
}
