import type { UpstreamRequestOptions } from '../../upstream/types/UpstreamRequestOptions.ts';

export type PreparedUpstreamRequest = {
  options: UpstreamRequestOptions;
  upstreamRequestBody: unknown;
  rewrittenMessageCount: number;
};
