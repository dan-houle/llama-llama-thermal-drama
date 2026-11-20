// The start of a request body, as text if it's UTF-8 and as base64 otherwise. size and sha256 cover
// all of the body that arrived.
export type BodySample = {
  size: number;
  sha256: string;
  truncated: boolean;
  text?: string;
  base64?: string;
};
