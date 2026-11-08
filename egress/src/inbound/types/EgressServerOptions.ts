import type { LogSink } from "../../log/types/LogSink.ts";
import type { Forwarder } from "../../outbound/Forwarder.ts";
import type { Allowlist } from "../../policy/Allowlist.ts";

export type EgressServerOptions = {
  allowlist: Allowlist;
  leafCert: string;
  leafKey: string;
  log: LogSink;
  forwarder: Forwarder;
};
