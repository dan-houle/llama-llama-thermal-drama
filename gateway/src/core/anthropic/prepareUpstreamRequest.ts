import { buildUpstreamRequestOptions } from '../upstream/buildUpstreamRequestOptions.ts';
import { rewriteAnthropicSystemMessages } from './rewriteAnthropicSystemMessages.ts';
import type { MessageCountTokensParams } from './schemas/MessageCountTokensParams.ts';
import type { MessageCreateParams } from './schemas/MessageCreateParams.ts';
import type { PreparedUpstreamRequest } from './types/PreparedUpstreamRequest.ts';
import { isSystemMessageParam } from './typeGuards/isSystemMessageParam.ts';

// The request to send llama-server's route at upstreamPath for a checked Messages body, with its
// system messages rewritten unless rewriteSystemMessages is off.
export function prepareUpstreamRequest({
  body,
  upstreamPath,
  upstreamHost,
  upstreamPort,
  upstreamKey,
  rewriteSystemMessages,
}: {
  body: MessageCreateParams | MessageCountTokensParams;
  upstreamPath: string;
  upstreamHost: string;
  upstreamPort: number;
  upstreamKey: string;
  rewriteSystemMessages: boolean;
}): PreparedUpstreamRequest {
  let upstreamRequestBody: unknown = body;
  let rewrittenMessageCount = 0;

  if (rewriteSystemMessages) {
    upstreamRequestBody = { ...body, messages: rewriteAnthropicSystemMessages(body.messages) };
    rewrittenMessageCount = body.messages.filter(isSystemMessageParam).length;
  }

  const options = buildUpstreamRequestOptions({
    host: upstreamHost,
    port: upstreamPort,
    key: upstreamKey,
    method: 'POST',
    path: upstreamPath,
    body: upstreamRequestBody,
  });

  return { options, upstreamRequestBody, rewrittenMessageCount };
}
