import type { IncomingMessage, ServerResponse } from 'node:http';
import { finished } from 'node:stream/promises';
import { sendText } from '../server/sendText.ts';
import { errorMessage } from '../util/errorMessage.ts';
import type { RequestEnding } from './types/RequestEnding.ts';

// Answers 403 with the reason once the request's body has arrived. Resolves with how it ended.
export async function refuseRequest({
  req,
  res,
  reason,
  signal,
}: {
  req: IncomingMessage;
  res: ServerResponse;
  reason: string;
  signal: AbortSignal;
}): Promise<RequestEnding> {
  try {
    // Answering while the client is still sending, then closing, can reset the connection before
    // the client reads the answer. The body is discarded as it arrives.
    req.resume();
    await finished(req);

    sendText(res, 403, reason);
    await finished(res);
  } catch (error) {
    return {
      result: 'refused',
      status: undefined,
      reason,
      error: signal.aborted ? 'the client left' : errorMessage(error),
      responseBytes: 0,
    };
  }

  return { result: 'refused', status: 403, reason, error: undefined, responseBytes: 0 };
}
