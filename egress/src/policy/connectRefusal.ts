import type { ConnectTarget } from '../tunnel/types/ConnectTarget.ts';

// Deny by default. Names match exactly, so a different case or a trailing dot is refused too.
const allowedHosts = new Set([
  'registry.npmjs.org',
  'github.com',
  'raw.githubusercontent.com',
  'api.github.com',
]);

// Why a CONNECT is refused, or null to open the tunnel.
export function connectRefusal(target: ConnectTarget): string | null {
  if (target.port !== 443) {
    return 'port not allowed';
  }
  if (!allowedHosts.has(target.host)) {
    return 'host not allowed';
  }
  return null;
}
