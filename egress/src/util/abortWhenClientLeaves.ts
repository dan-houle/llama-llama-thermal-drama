import type { ServerResponse } from 'node:http';

// Aborts if the client leaves before its response has finished, so the request to the site stops
// too.
export function abortWhenClientLeaves(res: ServerResponse): AbortSignal {
  const abortController = new AbortController();
  res.once('close', () => {
    if (!res.writableFinished) {
      abortController.abort();
    }
  });
  return abortController.signal;
}
