import type { FastifyReply, FastifyRequest, HookHandlerDoneFunction } from 'fastify';

// None of these carries a credential, so their values can be logged.
const loggedHeaders = [
  'user-agent',
  'anthropic-beta',
  'x-claude-code-session-id',
  'x-claude-code-prompt-id',
  'x-claude-code-request-class',
  'x-stainless-retry-count',
];

/**
 * Debug log an allowed list of safe headers
 */
export function logClientRequest(
  request: FastifyRequest,
  _reply: FastifyReply,
  done: HookHandlerDoneFunction,
): void {
  const { headers } = request;
  const clientRequestHeaders = Object.fromEntries(
    loggedHeaders.map((name) => [name, headers[name]]),
  );
  request.log.debug(
    {
      clientRequestHeaders,
      hasAuthorization: headers.authorization !== undefined,
      hasXApiKey: headers['x-api-key'] !== undefined,
    },
    'client request',
  );
  done();
}
