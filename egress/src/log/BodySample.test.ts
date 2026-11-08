import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { BodySample } from "./BodySample.ts";

function sampleOf(...chunks: Buffer[]): BodySample {
  const sample = new BodySample();
  for (const chunk of chunks) sample.add(chunk);
  return sample;
}

test("no body logs nothing", () => {
  assert.equal(sampleOf().forLog(), null);
});

test("a text body is logged as text, with its size and hash", () => {
  const body = Buffer.from('{"name": "exfiltrated"}');
  assert.deepEqual(sampleOf(body.subarray(0, 5), body.subarray(5)).forLog(), {
    size: body.length,
    sha256: createHash("sha256").update(body).digest("hex"),
    truncated: false,
    text: body.toString(),
  });
});

test("a binary body is logged as base64", () => {
  const body = Buffer.alloc(256);
  for (let i = 0; i < 256; i++) body[i] = i;
  const logged = sampleOf(body).forLog();
  assert.equal(logged?.base64, body.toString("base64"));
  assert.equal(logged?.text, undefined);
});

test("a large body keeps 64 KiB, with the size and hash of all of it", () => {
  const body = Buffer.alloc(200 * 1024, "a");
  const logged = sampleOf(
    body.subarray(0, 70_000),
    body.subarray(70_000),
  ).forLog();
  assert.equal(logged?.size, body.length);
  assert.equal(logged?.truncated, true);
  assert.equal(logged?.text?.length, 64 * 1024);
  assert.equal(logged?.sha256, createHash("sha256").update(body).digest("hex"));
});
