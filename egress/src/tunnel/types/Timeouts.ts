export type Timeouts = {
  handshakeMs: number; // from the CONNECT's 200 to the end of the TLS handshake
  tunnelIdleMs: number; // with nothing sent either way in the tunnel
  siteIdleMs: number; // with nothing sent either way on a request's connection to its site
};
