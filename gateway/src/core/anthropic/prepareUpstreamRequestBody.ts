import { rewriteAnthropicSystemMessages } from './rewriteAnthropicSystemMessages.ts';
import type { MessageCountTokensParams } from './schemas/MessageCountTokensParams.ts';
import type { MessageCreateParams } from './schemas/MessageCreateParams.ts';
import type { PreparedUpstreamRequestBody } from './types/PreparedUpstreamRequestBody.ts';
import { isSystemMessageParam } from './typeGuards/isSystemMessageParam.ts';

export function prepareUpstreamRequestBody({
  body,
  rewriteSystemMessages,
}: {
  body: MessageCreateParams | MessageCountTokensParams;
  rewriteSystemMessages: boolean;
}): PreparedUpstreamRequestBody {
  let upstreamRequestBody: unknown = body;
  let rewrittenMessageCount = 0;

  if (rewriteSystemMessages) {
    upstreamRequestBody = { ...body, messages: rewriteAnthropicSystemMessages(body.messages) };
    rewrittenMessageCount = body.messages.filter(isSystemMessageParam).length;
  }

  return { upstreamRequestBody, rewrittenMessageCount };
}
