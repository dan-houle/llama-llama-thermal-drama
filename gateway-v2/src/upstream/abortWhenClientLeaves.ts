import type { ServerResponse } from 'node:http';

/**
 * A signal that aborts if the client leaves before its response has finished. The gateway will
 * stop reading the response when the client leaves, but we need to tell the upstream server to
 * abort, or it will continue to process for a potentially long prompt.
 */
export function abortWhenClientLeaves(response: ServerResponse): AbortSignal {
  const abortController = new AbortController();
  response.once('close', () => {
    if (!response.writableFinished) {
      abortController.abort();
    }
  });
  return abortController.signal;
}
