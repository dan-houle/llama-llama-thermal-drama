import { createHash } from 'node:crypto';
import type { Readable } from 'node:stream';
import type { BodySample } from './types/BodySample.ts';

const MAX_SAMPLE_BYTES = 64 * 1024;

// Holds no more of the body than the sample. The function it returns describes what has arrived so
// far, if anything. Call it before anything reads the body: it leaves the body paused, and whatever
// reads it next starts it flowing with pipe() or resume(), so both see every chunk.
export function startBodySample(body: Readable): () => BodySample | undefined {
  const hash = createHash('sha256');
  const kept: Buffer[] = [];
  let keptBytes = 0;
  let size = 0;

  body.on('data', (chunk: Buffer) => {
    size += chunk.length;
    hash.update(chunk);
    if (keptBytes < MAX_SAMPLE_BYTES) {
      const part = chunk.subarray(0, MAX_SAMPLE_BYTES - keptBytes);
      kept.push(part);
      keptBytes += part.length;
    }
  });
  body.pause();

  return () => {
    if (size === 0) {
      return undefined;
    }
    const sample = Buffer.concat(kept);
    const truncated = size > keptBytes;
    // A copy, since a digest ends the hash and more of the body may still arrive.
    const sha256 = hash.copy().digest('hex');
    const text = decodeUtf8(sample, truncated);
    if (text === undefined) {
      return { size, sha256, truncated, base64: sample.toString('base64') };
    }
    return { size, sha256, truncated, text };
  };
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
