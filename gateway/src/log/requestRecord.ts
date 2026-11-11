import type { IncomingHttpHeaders } from "node:http";
import type { RequestRecord } from "./types/RequestRecord.ts";

export function requestRecord(
  method: string,
  path: string,
  headers: IncomingHttpHeaders,
  body?: Buffer,
): RequestRecord {
  if (body === undefined) return { method, path, headers };
  return { method, path, headers, body: parseJsonOrText(body) };
}

function parseJsonOrText(body: Buffer): unknown {
  if (body.length === 0) return null;
  const text = body.toString("utf8");
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}
