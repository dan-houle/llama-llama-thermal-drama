import type { ServerResponse } from 'node:http';

// Aborts if the client leaves before its response has finished, so the request to the site stops
// too.
export function abortWhenClientLeaves(response: ServerResponse): AbortSignal {
  const abortController = new AbortController();
  response.once('close', () => {
    if (!response.writableFinished) {
      abortController.abort();
    }
  });
  return abortController.signal;
}
