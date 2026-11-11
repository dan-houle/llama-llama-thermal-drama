import type { FastifyReply, FastifyRequest, HookHandlerDoneFunction } from 'fastify';

/**
 * Use an onRequest hook to log Claude Code's headers that say what a request is, at debug. Register
 * it before the client token check, so a refused request shows which credential headers it had,
 * though not their values.
 */
export function logClientRequest(
  request: FastifyRequest,
  _reply: FastifyReply,
  done: HookHandlerDoneFunction,
): void {
  const { headers } = request;
  request.log.debug(
    {
      sessionId: headers['x-claude-code-session-id'],
      promptId: headers['x-claude-code-prompt-id'],
      requestClass: headers['x-claude-code-request-class'],
      retryCount: headers['x-stainless-retry-count'],
      userAgent: headers['user-agent'],
      anthropicBeta: headers['anthropic-beta'],
      hasAuthorization: headers.authorization !== undefined,
      hasXApiKey: headers['x-api-key'] !== undefined,
    },
    'client request',
  );
  done();
}
