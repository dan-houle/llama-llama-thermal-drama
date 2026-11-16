// How a CONNECT ended, with or without a tunnel.
export type TunnelEnding = {
  result: 'closed' | 'refused' | 'failed';
  status: number | undefined; // the proxy's answer to the CONNECT, if the client was still there
  reason: string | undefined; // why the policy refused it
  error: string | undefined;
  requestCount: number; // how many requests the tunnel carried, refused ones too
};
