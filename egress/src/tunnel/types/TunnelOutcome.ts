// How one CONNECT tunnel ended, for its log line.
export type TunnelOutcome = {
  result: 'closed' | 'failed';
  connect: string; // the CONNECT target, as the client sent it
  status: number; // the proxy's answer to the CONNECT
  bytesSent: number; // to the site
  bytesReceived: number; // from the site
  durationMs: number;
  error: string | undefined;
};
