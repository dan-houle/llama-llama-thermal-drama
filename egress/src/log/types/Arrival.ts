// The first half of a log record: what arrived, as the client sent it.
export type Arrival = {
  time: string;
  method: string | null;
  connect: string | null; // the CONNECT target, host:port
  sni: string | null;
  host: string | null; // the first Host header; headers has every one
  path: string | null; // with its query
  headers: [string, string][];
};
