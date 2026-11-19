import { errorMessage } from '../util/errorMessage.ts';

// Why a request sent to the site failed, for its line.
export function siteFailureMessage({
  clientLeft,
  siteIdleTimedOut,
  siteIdleTimeoutMs,
  error,
}: {
  clientLeft: boolean;
  siteIdleTimedOut: boolean;
  siteIdleTimeoutMs: number;
  error: unknown;
}): string {
  if (clientLeft) {
    return 'the client left';
  }
  if (siteIdleTimedOut) {
    return `the connection to the site was idle for ${siteIdleTimeoutMs / 1000} s`;
  }
  return errorMessage(error);
}
