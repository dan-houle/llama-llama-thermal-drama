// What the proxy knows about one request inside a tunnel, before it goes
// anywhere.
export type RequestFacts = {
  tunnel: string; // the CONNECT host
  sni: string | null;
  method: string;
  target: string; // the request line's target, e.g. "/lodash"
  hostHeaders: string[];
  upgrade: boolean;
};
