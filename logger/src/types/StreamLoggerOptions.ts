import type { FieldSanitizer } from './FieldSanitizer.ts';
import type { LogDestination } from './LogDestination.ts';

export type StreamLoggerOptions = {
  destinations: LogDestination[];
  sanitizeFields?: FieldSanitizer;
};
