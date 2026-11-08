// What the request line and headers say about the body's length.
export type Framing = {
  httpVersion: string; // e.g. "1.1"
  contentLengths: string[]; // every Content-Length value, as sent
  transferEncodings: string[]; // every Transfer-Encoding value, as sent
};
