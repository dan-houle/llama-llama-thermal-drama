// A request body as the log keeps it: the first 64 KiB as text when it's
// UTF-8, as base64 otherwise, with the whole body's size and SHA-256.
export type BodyLog = {
  size: number;
  sha256: string;
  truncated: boolean;
  text?: string;
  base64?: string;
};
