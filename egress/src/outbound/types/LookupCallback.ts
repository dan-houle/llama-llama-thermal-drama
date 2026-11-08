import type { LookupFunction } from "node:net";

// The callback of https.request's lookup option.
export type LookupCallback = Parameters<LookupFunction>[2];
