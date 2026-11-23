import type { FieldSanitizer } from './FieldSanitizer.ts';
import type { LogDestination } from './LogDestination.ts';

export type LoggerOptions = {
  destinations: LogDestination[];
  sanitizeFields?: FieldSanitizer;
};
