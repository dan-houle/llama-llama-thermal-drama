import type { Resolver } from './Resolver.ts';

// For tests; production uses the defaults.
export type ForwarderOptions = {
  resolve?: Resolver;
  addressAllowed?: (address: string) => boolean;
  ca?: string;
  port?: number;
};
