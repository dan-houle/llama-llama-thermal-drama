// Stops DNS rebinding: a rebinding page sends its own domain as Host. For an open issue about
// ltd-gateway, see https://github.com/dan-houle/llama-llama-thermal-drama/issues/51.
const knownHostnames = new Set(['localhost', '127.0.0.1', 'ltd-gateway']);

// Any port is allowed. An IPv6 address, in brackets, never matches, and neither does a repeated
// Host, which arrives joined by a comma.
export function isKnownHost(hostHeader: string | undefined): boolean {
  if (hostHeader === undefined || hostHeader.includes(',')) {
    return false;
  }
  const [hostname = ''] = hostHeader.split(':', 1);
  return knownHostnames.has(hostname.toLowerCase());
}
