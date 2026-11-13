import type { LogSink } from '../../log/types/LogSink.ts';
import type { ForwarderOptions } from '../../outbound/types/ForwarderOptions.ts';
import type { Allowlist } from '../../policy/Allowlist.ts';

export type EgressServerUnderTestOptions = {
  allowlist?: Allowlist;
  log?: LogSink;
  forwarder?: ForwarderOptions;
};
