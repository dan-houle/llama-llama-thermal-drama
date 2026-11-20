import { createHash } from 'node:crypto';
import type { Readable } from 'node:stream';
import type { BodySample } from './types/BodySample.ts';

const MAX_SAMPLE_BYTES = 64 * 1024;

// Holds a bounded sample, with the size and hash of all bytes received so far.
export class BodySampler {
  private readonly hash = createHash('sha256');
  private readonly kept: Buffer[] = [];
  private keptBytes = 0;
  private size = 0;

  // Construct before anything reads the body. Leaves it paused until its reader
  // calls pipe() or resume(), so both the reader and sampler see every chunk.
  constructor(body: Readable) {
    body.on('data', (chunk: Buffer) => {
      this.onData(chunk);
    });
    body.pause();
  }

  snapshot(): BodySample | undefined {
    if (this.size === 0) {
      return undefined;
    }
    const sample = Buffer.concat(this.kept);
    const truncated = this.size > this.keptBytes;
    // A copy, since a digest ends the hash and more of the body may still arrive.
    const sha256 = this.hash.copy().digest('hex');
    const text = decodeUtf8(sample, truncated);
    if (text === undefined) {
      return { size: this.size, sha256, truncated, base64: sample.toString('base64') };
    }
    return { size: this.size, sha256, truncated, text };
  }

  private onData(chunk: Buffer): void {
    this.size += chunk.length;
    this.hash.update(chunk);
    if (this.keptBytes < MAX_SAMPLE_BYTES) {
      const part = chunk.subarray(0, MAX_SAMPLE_BYTES - this.keptBytes);
      this.kept.push(part);
      this.keptBytes += part.length;
    }
  }
}

function decodeUtf8(sample: Buffer, truncated: boolean): string | undefined {
  // Keeps a leading byte order mark, so the text holds every byte of the sample.
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
  try {
    // A sample cut short can end partway through a character, which streaming leaves out.
    return decoder.decode(sample, { stream: truncated });
  } catch {
    return undefined;
  }
}
