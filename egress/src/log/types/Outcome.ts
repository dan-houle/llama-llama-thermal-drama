import type { BodyLog } from './BodyLog.ts';

// The second half of a log record: what happened to the request.
export type Outcome = {
  decision: 'allow' | 'deny';
  reason: string | null;
  status: number | null;
  bytes: number | null; // of the response body
  address: string | null; // the site's address, once connected
  body: BodyLog | null; // a sample of the request body
  error?: string;
};
