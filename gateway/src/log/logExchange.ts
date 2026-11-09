import { getLogger } from "@logtape/logtape";
import { requestSummary } from "./requestSummary.ts";
import type { ExchangeRecord } from "./types/ExchangeRecord.ts";

const logger = getLogger(["gateway"]);

// Logs an exchange once it has ended: its summary at warning when it was
// refused, error when it failed and info otherwise, then its whole record at
// debug. status is what the client was answered.
export function logExchange(record: ExchangeRecord, status: number): void {
  const summary = requestSummary(record, status);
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
