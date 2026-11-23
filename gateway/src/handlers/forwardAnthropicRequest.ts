import { Readable } from 'node:stream';
import { HTTPException } from 'hono/http-exception';
import type { Logger } from 'ltd-logger/types/Logger';
import { prepareUpstreamRequestBody } from '../core/anthropic/prepareUpstreamRequestBody.ts';
import type { MessageCountTokensParams } from '../core/anthropic/schemas/MessageCountTokensParams.ts';
import type { MessageCreateParams } from '../core/anthropic/schemas/MessageCreateParams.ts';
import { buildUpstreamRequestOptions } from '../core/upstream/buildUpstreamRequestOptions.ts';
import { sendUpstreamRequest } from '../upstream/sendUpstreamRequest.ts';
import type { UpstreamResult } from '../upstream/types/UpstreamResult.ts';

export async function forwardAnthropicRequest({
  body,
  logger,
  reqId,
  clientLeftSignal,
  upstreamPath,
  upstreamHost,
  upstreamPort,
  upstreamKey,
  rewriteSystemMessages,
}: {
  body: MessageCreateParams | MessageCountTokensParams;
  logger: Logger;
  reqId: string;
  clientLeftSignal: AbortSignal;
  upstreamPath: string;
  upstreamHost: string;
  upstreamPort: number;
  upstreamKey: string;
  rewriteSystemMessages: boolean;
}): Promise<Response> {
  const { upstreamRequestBody, rewrittenMessageCount } = prepareUpstreamRequestBody({
    body,
    rewriteSystemMessages,
  });
  const options = buildUpstreamRequestOptions({
    host: upstreamHost,
    port: upstreamPort,
    key: upstreamKey,
    method: 'POST',
    path: upstreamPath,
    body: upstreamRequestBody,
  });

  logger.debug(
    {
      reqId,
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
      { reqId, rewrittenMessages: rewrittenMessageCount, upstreamRequestBody },
      'upstream request body',
    );
  }

  const result = await sendUpstreamRequest({ logger, reqId, clientLeftSignal, options });
  return answerFromUpstream(result);
}

function answerFromUpstream(upstream: UpstreamResult): Response {
  switch (upstream.result) {
    case 'answered': {
      // node-server cancels the body when the client leaves, which destroys llama-server's
      // response. @types/node types stream/web's ReadableStream apart from the global one, though
      // they're the same class.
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
      // The error names llama-server's address, so only the log gets it.
      throw new HTTPException(502, {
        message: "upstream didn't answer the gateway's request",
        cause: upstream.error,
      });
    case 'aborted':
      // No one reads this answer. 499 is nginx's status for a client that left.
      return new Response(null, { status: 499 });
  }
}
