export type LlamaUpstreamOptions = {
  readonly host: string;
  readonly port: number;
  readonly serverKey: string; // llama-server's key, sent upstream and never logged
};
