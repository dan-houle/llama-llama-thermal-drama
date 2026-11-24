import type { Socket } from 'node:net';
import type { SecureContext } from 'node:tls';
import type { Logger } from 'ltd-logger/types/Logger';
import type { Allowlist } from '../../policy/types/Allowlist.ts';
import type { Timeouts } from './Timeouts.ts';

export type TunnelOptions = {
  clientSocket: Socket;
  head: Buffer;
  connectHost: string;
  siteIpAddress: string;
  secureContext: SecureContext;
  timeouts: Timeouts;
  allowlist: Allowlist;
  logger: Logger;
};
