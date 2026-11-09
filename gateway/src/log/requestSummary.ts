import type { ExchangeRecord } from "./types/ExchangeRecord.ts";
import type { RequestSummary } from "./types/RequestSummary.ts";

export function requestSummary(
  record: ExchangeRecord,
  status: number,
): RequestSummary {
  const requestClass = record.request.headers["x-claude-code-request-class"];
  return {
    seq: record.seq,
    class: String(requestClass ?? "none"),
    method: record.request.method,
    path: record.request.path,
    status,
    started_at: record.started_at,
    timings_ms: record.timings_ms,
    bytes: record.bytes,
    refused: record.refused,
    folded: record.folded,
    error: record.error,
  };
}
