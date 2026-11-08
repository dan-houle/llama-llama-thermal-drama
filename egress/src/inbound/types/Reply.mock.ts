export type Reply = {
  status: number | null;
  headers: Record<string, string>;
  body: Buffer;
};
