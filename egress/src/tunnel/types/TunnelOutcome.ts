export type TunnelOutcome = {
  result: 'closed' | 'refused' | 'failed';
  connect: string; // the CONNECT target, as the client sent it
  status: number; // the proxy's answer to the CONNECT
  durationMs: number;
  reason: string | undefined; // why the policy refused it
  error: string | undefined;
};
