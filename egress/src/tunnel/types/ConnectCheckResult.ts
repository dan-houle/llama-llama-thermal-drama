// What the checks decide for a CONNECT: where its tunnel's requests go, why the policy refused it,
// or what failed, with the proxy's answer.
export type ConnectCheckResult =
  | { result: 'allowed'; connectHost: string; siteIpAddress: string }
  | { result: 'refused'; reason: string }
  | { result: 'failed'; status: number; clientMessage: string; error: string };
