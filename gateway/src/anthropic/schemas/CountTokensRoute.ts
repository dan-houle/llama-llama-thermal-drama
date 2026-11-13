import type { ValidatedRequest } from '../../types/ValidatedRequest.ts';
import { MessageCountTokensParamsSchema } from './MessageCountTokensParams.ts';
import { MessageBaseHeadersSchema } from './MessageBaseHeaders.ts';
import { MessageBaseQuerySchema } from './MessageBaseQuery.ts';

export const CountTokensRouteSchema = {
  headers: MessageBaseHeadersSchema,
  querystring: MessageBaseQuerySchema,
  body: MessageCountTokensParamsSchema,
};

export type CountTokensRequest = ValidatedRequest<typeof CountTokensRouteSchema>;
