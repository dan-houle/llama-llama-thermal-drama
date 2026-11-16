import type { ParsedConnectTarget } from '../tunnel/types/ParsedConnectTarget.ts';
import { allowlist } from './allowlist.ts';

// Why a CONNECT is refused, or null to open the tunnel.
export function connectRefusalReason(parsedConnectTarget: ParsedConnectTarget): string | null {
  if (parsedConnectTarget.port !== 443) {
    return 'port not allowed';
  }
  if (!allowlist.has(parsedConnectTarget.host)) {
    return 'host not allowed';
  }
  return null;
}
