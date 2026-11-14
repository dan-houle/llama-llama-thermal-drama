import type { ServerResponse } from 'node:http';

// A signal that aborts if the client leaves before its response has finished, so the request to
// the site stops too. Copied from the gateway.
export function abortWhenClientLeaves(response: ServerResponse): AbortSignal {
  const abortController = new AbortController();
  response.once('close', () => {
    if (!response.writableFinished) {
      abortController.abort();
    }
  });
  return abortController.signal;
}
