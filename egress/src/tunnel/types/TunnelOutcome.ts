export type TunnelOutcome = {
  result: 'closed' | 'refused' | 'failed';
  connect: string; // the CONNECT target, as the client sent it
  status: number | undefined; // the proxy's answer to the CONNECT, if the client was still there
  reason: string | undefined; // why the policy refused it
  error: string | undefined;
  durationMs: number;
  requests: number; // how many requests the tunnel carried, refused ones too
};
