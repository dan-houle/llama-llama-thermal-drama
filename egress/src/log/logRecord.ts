// Builds the two halves of a log record: what arrived and what happened.
import type { IncomingMessage } from "node:http";
import type { Arrival } from "./types/Arrival.ts";
import type { BodyLog } from "./types/BodyLog.ts";
import type { Outcome } from "./types/Outcome.ts";

// Logged as <redacted>, matching the gateway.
const SECRET_HEADERS = [
  "authorization",
  "x-api-key",
  "proxy-authorization",
  "cookie",
];

// An ordinary request, with the CONNECT target and SNI of its tunnel, or
// nulls outside one.
export function requestArrival(
  req: IncomingMessage,
  connect: string | null,
  sni: string | null,
): Arrival {
  return {
    time: new Date().toISOString(),
    method: req.method ?? null,
    connect,
    sni,
    host: req.headers.host ?? null,
    path: req.url ?? null,
    headers: headersForLog(req.rawHeaders),
  };
}

// A CONNECT, whose target is the request line's.
export function connectArrival(req: IncomingMessage): Arrival {
  return {
    time: new Date().toISOString(),
    method: "CONNECT",
    connect: req.url ?? null,
    sni: null,
    host: req.headers.host ?? null,
    path: null,
    headers: headersForLog(req.rawHeaders),
  };
}

// Bytes Node's HTTP parser couldn't read as a request, so only the tunnel is
// known.
export function unparsedArrival(
  connect: string | null,
  sni: string | null,
): Arrival {
  return {
    time: new Date().toISOString(),
    method: null,
    connect,
    sni,
    host: null,
    path: null,
    headers: [],
  };
}

// A request refused before anything was sent.
export function denial(
  reason: string,
  status: number,
  body: BodyLog | null,
): Outcome {
  return { decision: "deny", reason, status, bytes: null, address: null, body };
}

// Name and value pairs as received, duplicates and order kept, with
// credentials redacted. rawHeaders alternates names and values.
export function headersForLog(
  rawHeaders: readonly string[],
): [string, string][] {
  const pairs: [string, string][] = [];
  for (let i = 0; i + 1 < rawHeaders.length; i += 2) {
    const name = rawHeaders[i];
    const value = rawHeaders[i + 1];
    if (name === undefined || value === undefined) break;
    const secret = SECRET_HEADERS.includes(name.toLowerCase());
    pairs.push([name, secret ? "<redacted>" : value]);
  }
  return pairs;
}
