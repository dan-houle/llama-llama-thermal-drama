import { addressRefusalReason } from '../policy/addressRefusalReason.ts';
import type { Allowlist } from '../policy/AllowlistSchema.ts';
import { connectRefusalReason } from '../policy/connectRefusalReason.ts';
import { errorMessage } from '../util/errorMessage.ts';
import { lookupIpv4Addresses } from './lookupIpv4Addresses.ts';
import { parseConnectTarget } from './parseConnectTarget.ts';
import type { ConnectCheckResult } from './types/ConnectCheckResult.ts';

// Decides a CONNECT from its target: the host must be allowed, on port 443, and resolve to public
// addresses only.
export async function checkConnect({
  connectTarget,
  allowlist,
}: {
  connectTarget: string;
  allowlist: Allowlist;
}): Promise<ConnectCheckResult> {
  const parsedConnectTarget = parseConnectTarget(connectTarget);
  if (parsedConnectTarget === null) {
    const clientMessage = 'CONNECT target must be host:port';
    return { result: 'failed', status: 400, clientMessage, error: clientMessage };
  }

  // Before the lookup, so a refused name never reaches a DNS resolver.
  const targetRefusalReason = connectRefusalReason({ parsedConnectTarget, allowlist });
  if (targetRefusalReason !== null) {
    return { result: 'refused', reason: targetRefusalReason };
  }

  // Once per tunnel: every request in it goes to the first address.
  let siteIpAddresses: [string, ...string[]];
  try {
    siteIpAddresses = await lookupIpv4Addresses(parsedConnectTarget.host);
  } catch (error) {
    const clientMessage = 'could not resolve the host';
    return { result: 'failed', status: 502, clientMessage, error: errorMessage(error) };
  }

  const ipAddressRefusalReason = addressRefusalReason(siteIpAddresses);
  if (ipAddressRefusalReason !== null) {
    return { result: 'refused', reason: ipAddressRefusalReason };
  }

  return {
    result: 'allowed',
    connectHost: parsedConnectTarget.host,
    siteIpAddress: siteIpAddresses[0],
  };
}
