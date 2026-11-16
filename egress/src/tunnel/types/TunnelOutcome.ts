import type { TunnelEnding } from './TunnelEnding.ts';

export type TunnelOutcome = TunnelEnding & {
  connectTarget: string; // the CONNECT target, as the client sent it
  durationMs: number;
};
