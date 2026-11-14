import type { ConnectTarget } from '../tunnel/types/ConnectTarget.ts';
import { allowlist } from './allowlist.ts';

// Why a CONNECT is refused, or null to open the tunnel.
export function connectRefusal(target: ConnectTarget): string | null {
  if (target.port !== 443) {
    return 'port not allowed';
  }
  if (!allowlist.has(target.host)) {
    return 'host not allowed';
  }
  return null;
}
