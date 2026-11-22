import { Readable } from 'node:stream';
import { HTTPException } from 'hono/http-exception';
import type { Logger } from 'pino';
import { prepareUpstreamRequest } from '../core/anthropic/prepareUpstreamRequest.ts';
import type { MessageCountTokensParams } from '../core/anthropic/schemas/MessageCountTokensParams.ts';
import type { MessageCreateParams } from '../core/anthropic/schemas/MessageCreateParams.ts';
import { sendUpstreamRequest } from '../upstream/sendUpstreamRequest.ts';
import type { UpstreamResult } from '../upstream/types/UpstreamResult.ts';

// Forwards a checked Messages request to llama-server's route at upstreamPath, with its system
// messages rewritten unless rewriteSystemMessages is off, and answers with llama-server's response.
export async function forwardAnthropicRequest({
  body,
  logger,
  clientLeftSignal,
  upstreamPath,
  upstreamHost,
  upstreamPort,
  upstreamKey,
  rewriteSystemMessages,
}: {
  body: MessageCreateParams | MessageCountTokensParams;
  logger: Logger;
  clientLeftSignal: AbortSignal;
  upstreamPath: string;
  upstreamHost: string;
  upstreamPort: number;
  upstreamKey: string;
  rewriteSystemMessages: boolean;
}): Promise<Response> {
  const { options, upstreamRequestBody, rewrittenMessageCount } = prepareUpstreamRequest({
    body,
    upstreamPath,
    upstreamHost,
    upstreamPort,
    upstreamKey,
    rewriteSystemMessages,
  });

  logger.debug(
    {
      path: options.path,
      bytes: Buffer.byteLength(options.body),
      model: body.model,
      messages: body.messages.length,
      rewrittenMessages: rewrittenMessageCount,
    },
    'upstream request',
  );
  if (rewrittenMessageCount > 0) {
    logger.trace(
      { rewrittenMessages: rewrittenMessageCount, upstreamRequestBody },
      'upstream request body',
    );
  }

  const result = await sendUpstreamRequest({ logger, clientLeftSignal, options });
  return answerFromUpstream(result);
}

function answerFromUpstream(upstream: UpstreamResult): Response {
  switch (upstream.result) {
    // llama-server's status and body, errors included, with only its content-type header.
    // node-server cancels the body when the client leaves, which destroys llama-server's response.
    // @types/node types stream/web's ReadableStream apart from the global one, though they're the
    // same class.
    case 'answered': {
      const body = Readable.toWeb(upstream.body) as ReadableStream<Uint8Array>;
      const headers =
        upstream.contentType === undefined ? {} : { 'content-type': upstream.contentType };
      return new Response(body, { status: upstream.status, headers });
    }
    case 'refused':
      throw new HTTPException(502, {
        message: `upstream refused the gateway's request with ${upstream.status}`,
      });
    case 'failed':
      throw new HTTPException(502, { message: upstream.message, cause: upstream.error });
    // No one reads this answer. 499 is nginx's status for a client that left.
    case 'aborted':
      return new Response(null, { status: 499 });
  }
}
