import type { ExchangeRecord } from "./types/ExchangeRecord.ts";

// A request's record as it arrived. Its headers are kept as sent: the log
// redacts them when it writes the record.
export function arrivalRecord(
  seq: number,
  startedAt: Date,
  request: Omit<ExchangeRecord["request"], "body">,
  body: Buffer,
): ExchangeRecord {
  return {
    seq,
    started_at: startedAt.toISOString(),
    timings_ms: {},
    bytes: { received: body.length, forwarded: 0, returned: 0 },
    request: { ...request, body: bodyForLog(body) },
  };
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
