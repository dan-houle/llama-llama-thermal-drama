// Why a request is refused before its body is read, or null: framing two
// parsers could read differently, the basis of request smuggling, or a
// declared size over the limit. It matches mitmproxy's validate_headers;
// Node's parser catches some cases first.
import { MAX_REQUEST_BODY } from "../limits.ts";
import type { Framing } from "./types/Framing.ts";

const PLAIN_DIGITS = /^(0|[1-9][0-9]*)$/;

export function bodyRefusal(framing: Framing): string | null {
  const { contentLengths, transferEncodings } = framing;
  if (contentLengths.length > 0 && transferEncodings.length > 0) {
    return "both Content-Length and Transfer-Encoding";
  }
  if (contentLengths.length > 1) return "more than one Content-Length";
  if (transferEncodings.length > 1) return "more than one Transfer-Encoding";
  // At most one of each is left, so the first is the only one.
  const [contentLength] = contentLengths;
  const [transferEncoding] = transferEncodings;
  if (contentLength !== undefined) {
    const length = contentLength.trim();
    if (!PLAIN_DIGITS.test(length)) return "Content-Length isn't plain digits";
    if (Number(length) > MAX_REQUEST_BODY) return "request body too large";
  }
  if (transferEncoding !== undefined) {
    if (framing.httpVersion !== "1.1")
      return "Transfer-Encoding before HTTP/1.1";
    // Stricter than mitmproxy, which also allows a compression coding before
    // chunked: no client of ours sends one.
    if (transferEncoding.trim().toLowerCase() !== "chunked") {
      return "Transfer-Encoding other than chunked";
    }
  }
  return null;
}
