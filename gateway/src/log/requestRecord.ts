import type { IncomingHttpHeaders } from "node:http";
import type { RequestRecord } from "./types/RequestRecord.ts";

// A request's record, as it arrived. Without a body, for a request refused
// before its body was read.
export function requestRecord(
  method: string,
  path: string,
  headers: IncomingHttpHeaders,
  body?: Buffer,
): RequestRecord {
  if (body === undefined) return { method, path, headers };
  return { method, path, headers, body: bodyForLog(body) };
}

// Parsed JSON when the body is JSON, so the log stays readable; the raw text
// otherwise.
function bodyForLog(body: Buffer): unknown {
  if (body.length === 0) return null;
  const text = body.toString("utf8");
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}
