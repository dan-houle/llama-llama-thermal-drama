import type { IncomingMessage, ServerResponse } from 'node:http';
import { finished } from 'node:stream/promises';
import { sendProxyAnswer } from '../server/sendProxyAnswer.ts';
import { errorMessage } from '../util/errorMessage.ts';
import type { RequestEnding } from './types/RequestEnding.ts';

// Answers with the status and reason once the request's body has arrived. Resolves with how it
// ended.
export async function refuseRequest({
  req,
  res,
  status,
  reason,
  clientLeftSignal,
}: {
  req: IncomingMessage;
  res: ServerResponse;
  status: 403 | 501;
  reason: string;
  clientLeftSignal: AbortSignal;
}): Promise<RequestEnding> {
  try {
    // Answering while the client is still sending, then closing, can reset the connection before
    // the client reads the answer. The body is discarded as it arrives.
    req.resume();
    await finished(req);

    sendProxyAnswer(res, status, reason);
    await finished(res);
  } catch (error) {
    return {
      result: 'refused',
      status: undefined,
      reason,
      error: clientLeftSignal.aborted ? 'the client left' : errorMessage(error),
      responseBytes: 0,
    };
  }

  return { result: 'refused', status, reason, error: undefined, responseBytes: 0 };
}
