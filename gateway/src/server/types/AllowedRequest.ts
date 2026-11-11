import type { ServerResponse } from "node:http";
import type { RequestRecord } from "../../log/types/RequestRecord.ts";
import type { SystemMessageRewrite } from "../../systemMessages/types/SystemMessageRewrite.ts";
import type { RequestStart } from "./RequestStart.ts";

export type AllowedRequest = {
  readonly requestStart: RequestStart;
  readonly clientRequest: RequestRecord;
  readonly clientResponse: ServerResponse;
  readonly receivedBytes: number;
  readonly rewrite: SystemMessageRewrite | null;
  readonly upstreamBody: Buffer; // after the rewrite
  readonly shutdownSignal: AbortSignal;
};
