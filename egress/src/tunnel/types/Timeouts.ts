export type Timeouts = {
  handshakeTimeoutMs: number; // from the CONNECT's 200 to the end of the TLS handshake
  requestHeadTimeoutMs: number; // for a request's head, while the tunnel has none in progress
  tunnelIdleTimeoutMs: number; // with nothing sent either way in the tunnel
  siteIdleTimeoutMs: number; // with nothing sent either way on a request's connection to its site
};
