import { once } from 'node:events';
import { request, type IncomingMessage } from 'node:http';
import type { UpstreamRequestOptions } from './types/UpstreamRequestOptions.ts';

/**
 * Sends one request upstream and resolves with its response once the first bytes arrive. Rejects if
 * the request fails or the signal aborts, which also drops the request upstream at any point.
 */
export async function requestUpstream(
  options: UpstreamRequestOptions,
  signal: AbortSignal,
): Promise<IncomingMessage> {
  const outgoing = request({
    host: options.host,
    port: options.port,
    method: options.method,
    path: options.path,
    headers: options.headers,
    signal,
  });
  outgoing.end(options.body);

  // events.once types every event's arguments as any[]; 'response' passes one IncomingMessage.
  const [upstreamResponse] = (await once(outgoing, 'response', { signal })) as [IncomingMessage];

  // Wait for the first bytes before answering: if the client left before them, Fastify would log a
  // 500 error.
  await once(upstreamResponse, 'readable', { signal });
  return upstreamResponse;
}
