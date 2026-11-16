import { allowlist } from './allowlist.ts';

// Why a request in a tunnel is refused, or null to send it. A CDN picks the site from the SNI and
// Host, and a server from an absolute URL in the request line, so each name must be the CONNECT
// host, exactly as the allowlist matched it. Then one of that host's rules must allow the method
// and path.
export function requestRefusal(request: {
  connectHost: string;
  sni: string | undefined;
  method: string;
  target: string; // the request line's target
  hostHeaders: string[];
  upgrade: boolean; // whether there's an Upgrade header
  hasBody: boolean; // whether the head says a body follows
}): string | null {
  const { connectHost, sni, method, target, hostHeaders, upgrade, hasBody } = request;
  if (sni !== connectHost) {
    return "SNI doesn't match the tunnel";
  }
  // An absolute URL names its own site, and "*" names no path.
  if (!target.startsWith('/')) {
    return 'request line must be a plain path';
  }
  if (hostHeaders.length !== 1) {
    return 'needs exactly one Host header';
  }
  // A client may name the default port, the only one a tunnel goes to.
  const [hostHeader] = hostHeaders;
  if (hostHeader !== connectHost && hostHeader !== `${connectHost}:443`) {
    return "Host doesn't match the tunnel";
  }
  // An upgrade would switch the connection to a protocol the proxy doesn't parse.
  if (upgrade) {
    return 'upgrades not allowed';
  }
  // A site may ignore a GET's framing and read its body as another request, and no allowed client
  // sends one.
  if (hasBody && (method === 'GET' || method === 'HEAD')) {
    return "GET and HEAD can't have a body";
  }
  const rules = allowlist.get(connectHost) ?? [];
  if (!rules.some((rule) => rule.methods.includes(method) && rule.path.test(target))) {
    return 'method or path not allowed';
  }
  return null;
}
