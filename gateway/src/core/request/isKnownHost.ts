// Stops DNS rebinding, since a rebinding page sends its own domain as Host, unless that domain is
// ltd-gateway: https://github.com/dan-houle/llama-llama-thermal-drama/issues/51.
const knownHostnames = new Set(['localhost', '127.0.0.1', 'ltd-gateway']);

// A repeated Host arrives joined by a comma. An IPv6 address, in brackets, never matches.
export function isKnownHost(hostHeader: string | undefined): boolean {
  if (hostHeader === undefined || hostHeader.includes(',')) {
    return false;
  }
  const [hostname = ''] = hostHeader.split(':', 1);
  return knownHostnames.has(hostname.toLowerCase());
}
