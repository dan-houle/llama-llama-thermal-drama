// The first 64 KiB of a body as it streams past, plus the whole body's size
// and SHA-256, so no body is held in memory.
import { createHash, type Hash } from "node:crypto";
import type { BodyLog } from "./types/BodyLog.ts";

// How much of a request body the log keeps.
export const BODY_SAMPLE_BYTES = 64 * 1024;

export class BodySample {
  size = 0;
  private readonly hash: Hash = createHash("sha256");
  private readonly kept: Buffer[] = [];
  private keptBytes = 0;

  add(chunk: Buffer): void {
    this.size += chunk.length;
    this.hash.update(chunk);
    if (this.keptBytes < BODY_SAMPLE_BYTES) {
      const part = chunk.subarray(0, BODY_SAMPLE_BYTES - this.keptBytes);
      this.kept.push(part);
      this.keptBytes += part.length;
    }
  }

  // The sample as text when it's UTF-8, as base64 otherwise. null for no body.
  forLog(): BodyLog | null {
    if (this.size === 0) return null;
    const sample = Buffer.concat(this.kept);
    const record: BodyLog = {
      size: this.size,
      sha256: this.hash.copy().digest("hex"),
      truncated: this.size > BODY_SAMPLE_BYTES,
    };
    try {
      record.text = new TextDecoder("utf-8", { fatal: true }).decode(sample);
    } catch {
      record.base64 = sample.toString("base64");
    }
    return record;
  }
}
