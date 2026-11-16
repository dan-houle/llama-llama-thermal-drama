import { addressRefusal } from '../policy/addressRefusal.ts';
import { connectRefusal } from '../policy/connectRefusal.ts';
import { errorMessage } from '../util/errorMessage.ts';
import { lookupAddresses } from './lookupAddresses.ts';
import { parseConnectTarget } from './parseConnectTarget.ts';
import type { ConnectCheck } from './types/ConnectCheck.ts';

// Decides a CONNECT from its target: the host must be allowed, on port 443, and resolve to public
// addresses only.
export async function checkConnect(connect: string): Promise<ConnectCheck> {
  const target = parseConnectTarget(connect);
  if (target === null) {
    const message = 'CONNECT target must be host:port';
    return { result: 'failed', status: 400, message, error: message };
  }

  // Before the lookup, so a refused name never reaches a DNS resolver.
  const hostRefusal = connectRefusal(target);
  if (hostRefusal !== null) {
    return { result: 'refused', reason: hostRefusal };
  }

  // Once per tunnel: every request in it goes to the first address.
  let addresses: [string, ...string[]];
  try {
    addresses = await lookupAddresses(target.host);
  } catch (error) {
    const message = 'could not resolve the host';
    return { result: 'failed', status: 502, message, error: errorMessage(error) };
  }

  const lookupRefusal = addressRefusal(addresses);
  if (lookupRefusal !== null) {
    return { result: 'refused', reason: lookupRefusal };
  }

  return { result: 'allowed', host: target.host, address: addresses[0] };
}
