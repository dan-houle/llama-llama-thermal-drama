// None of these carries a credential, so their values can be logged.
const loggedHeaders = [
  'user-agent',
  'anthropic-beta',
  'x-claude-code-session-id',
  'x-claude-code-prompt-id',
  'x-claude-code-request-class',
  'x-stainless-retry-count',
];

// The log fields for a client's headers: Claude Code's own, and whether a token or x-api-key was
// sent, but not their values.
export function clientRequestHeaderFields(headers: Record<string, string | undefined>): {
  clientRequestHeaders: Record<string, string | undefined>;
  hasAuthorization: boolean;
  hasXApiKey: boolean;
} {
  return {
    clientRequestHeaders: Object.fromEntries(loggedHeaders.map((name) => [name, headers[name]])),
    hasAuthorization: headers['authorization'] !== undefined,
    hasXApiKey: headers['x-api-key'] !== undefined,
  };
}
