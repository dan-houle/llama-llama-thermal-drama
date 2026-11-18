import type { Socket } from 'node:net';
import type { SecureContext } from 'node:tls';
import type { Logger } from 'pino';
import type { Timeouts } from './Timeouts.ts';

export type TunnelOptions = {
  clientSocket: Socket;
  head: Buffer;
  connectHost: string;
  siteIpAddress: string;
  secureContext: SecureContext;
  timeouts: Timeouts;
  logger: Logger;
};
