import { getLogger } from "@logtape/logtape";
import type { ExchangeRecord } from "./types/ExchangeRecord.ts";

const logger = getLogger(["gateway"]);

// status is what the client got, which can differ from llama-server's.
export function logExchange(record: ExchangeRecord, status: number): void {
  const requestClass = record.request.headers["x-claude-code-request-class"];
  // Without headers or bodies: only debug logs those.
  const summary = {
    seq: record.seq,
    class: String(requestClass ?? "none"),
    method: record.request.method,
    path: record.request.path,
    status,
    started_at: record.started_at,
    timings_ms: record.timings_ms,
    bytes: record.bytes,
    refused: record.refused,
    rewritten_system_messages: record.rewritten_system_messages,
    error: record.error,
  };
  if (record.refused) {
    logger.warning(
      "request {seq}: {class} {method} {path} {status} refused",
      summary,
    );
  } else if (record.error !== undefined) {
    logger.error(
      "request {seq}: {class} {method} {path} {status} {error}",
      summary,
    );
  } else {
    logger.info(
      "request {seq}: {class} {method} {path} {status} in {timings_ms.end}ms",
      summary,
    );
  }
  logger.debug(
    "request {seq}: received {bytes.received} bytes, forwarded {bytes.forwarded}, returned {bytes.returned}",
    { ...summary, ...record },
  );
}
