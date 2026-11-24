import type { FieldSanitizer } from './FieldSanitizer.ts';
import type { LogDestination } from './LogDestination.ts';

export type StreamLoggerOptions = {
  destinations: LogDestination[];
  // Past this many bytes waiting for one destination, logging throws, so memory stays bounded and
  // no line is dropped.
  maxQueuedBytes: number;
  sanitizeFields?: FieldSanitizer;
};
