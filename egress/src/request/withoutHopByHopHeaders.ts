import type { IncomingHttpHeaders, OutgoingHttpHeaders } from 'node:http';

// Headers about one connection, which never cross the proxy in either direction. Expect too, since
// Node's server answers it itself.
const HOP_BY_HOP_HEADERS = [
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'proxy-connection',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'expect',
];

// Drops any header the Connection header names too.
export function withoutHopByHopHeaders(headers: IncomingHttpHeaders): OutgoingHttpHeaders {
  const dropped = new Set(HOP_BY_HOP_HEADERS);
  for (const name of (headers.connection ?? '').split(',')) {
    dropped.add(name.trim().toLowerCase());
  }
  const kept: OutgoingHttpHeaders = {};
  for (const [name, value] of Object.entries(headers)) {
    if (value !== undefined && !dropped.has(name)) {
      kept[name] = value;
    }
  }
  return kept;
}
