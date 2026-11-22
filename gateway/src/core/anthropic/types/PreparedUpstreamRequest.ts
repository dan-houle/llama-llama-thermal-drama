import type { UpstreamRequestOptions } from '../../upstream/types/UpstreamRequestOptions.ts';

export type PreparedUpstreamRequest = {
  options: UpstreamRequestOptions;
  // The body options.body encodes.
  upstreamRequestBody: unknown;
  rewrittenMessageCount: number;
};
