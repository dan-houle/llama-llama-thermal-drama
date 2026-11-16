import type { IncomingHttpHeaders } from 'node:http';

// Whether a request's head says a body follows. Node has already refused a length that isn't plain
// digits.
export function requestHasBody(headers: IncomingHttpHeaders): boolean {
  if (headers['transfer-encoding'] !== undefined) {
    return true;
  }
  const length = headers['content-length'];
  return length !== undefined && BigInt(length) > 0n;
}
