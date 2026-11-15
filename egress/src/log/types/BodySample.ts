// A request body as its record keeps it: the first 64 KiB, as text when that's UTF-8 and as base64
// otherwise, with the size and SHA-256 of all of the body that arrived.
export type BodySample = {
  size: number;
  sha256: string;
  truncated: boolean; // whether the body was longer than the sample
  text?: string;
  base64?: string;
};
