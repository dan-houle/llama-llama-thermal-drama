// Deny by default: a CONNECT reaches only these hosts, and the proxy's certificate names only
// them. Names match exactly, so a different case or a trailing dot is refused too.
export const allowedHosts: ReadonlySet<string> = new Set([
  'registry.npmjs.org',
  'github.com',
  'raw.githubusercontent.com',
  'api.github.com',
]);
