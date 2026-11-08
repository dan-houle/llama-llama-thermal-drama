import { test } from "node:test";
import assert from "node:assert/strict";
import { MAX_REQUEST_BODY } from "../limits.ts";
import { bodyRefusal } from "./bodyRefusal.ts";
import type { Framing } from "./types/Framing.ts";

function framing(changes: Partial<Framing> = {}): Framing {
  return {
    httpVersion: "1.1",
    contentLengths: [],
    transferEncodings: [],
    ...changes,
  };
}

test("no body, a plain Content-Length, or chunked alone is fine", () => {
  assert.equal(bodyRefusal(framing()), null);
  for (const value of ["0", "4", String(MAX_REQUEST_BODY), " 4 "]) {
    assert.equal(
      bodyRefusal(framing({ contentLengths: [value] })),
      null,
      value,
    );
  }
  for (const value of ["chunked", "Chunked", " chunked "]) {
    assert.equal(
      bodyRefusal(framing({ transferEncodings: [value] })),
      null,
      value,
    );
  }
});

test("a declared size over the limit is refused", () => {
  for (const value of [
    String(MAX_REQUEST_BODY + 1),
    "99999999999999999999999",
  ]) {
    assert.equal(
      bodyRefusal(framing({ contentLengths: [value] })),
      "request body too large",
      value,
    );
  }
});

test("both kinds of framing at once are refused", () => {
  assert.equal(
    bodyRefusal(
      framing({ contentLengths: ["4"], transferEncodings: ["chunked"] }),
    ),
    "both Content-Length and Transfer-Encoding",
  );
});

test("repeated framing headers are refused, even when they agree", () => {
  assert.equal(
    bodyRefusal(framing({ contentLengths: ["4", "4"] })),
    "more than one Content-Length",
  );
  assert.equal(
    bodyRefusal(framing({ transferEncodings: ["chunked", "chunked"] })),
    "more than one Transfer-Encoding",
  );
});

test("a Content-Length that isn't plain digits is refused", () => {
  for (const value of ["04", "+4", "-1", "4, 4", "4.0", "0x4", ""]) {
    assert.equal(
      bodyRefusal(framing({ contentLengths: [value] })),
      "Content-Length isn't plain digits",
      value,
    );
  }
});

test("Transfer-Encoding must be chunked alone, on HTTP/1.1", () => {
  for (const value of [
    "gzip",
    "xchunked",
    "chunked, chunked",
    "gzip, chunked",
    "identity",
  ]) {
    assert.equal(
      bodyRefusal(framing({ transferEncodings: [value] })),
      "Transfer-Encoding other than chunked",
      value,
    );
  }
  assert.equal(
    bodyRefusal(
      framing({ httpVersion: "1.0", transferEncodings: ["chunked"] }),
    ),
    "Transfer-Encoding before HTTP/1.1",
  );
});
