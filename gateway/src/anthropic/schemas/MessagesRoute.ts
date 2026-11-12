import type { ValidatedRequest } from '../../types/ValidatedRequest.ts';
import { MessageBaseHeadersSchema } from './MessageBaseHeaders.ts';
import { MessageCreateParamsSchema } from './MessageCreateParams.ts';
import { MessageBaseQuerySchema } from './MessageBaseQuery.ts';

export const MessagesRouteSchema = {
  headers: MessageBaseHeadersSchema,
  querystring: MessageBaseQuerySchema,
  body: MessageCreateParamsSchema,
};

export type MessagesRequest = ValidatedRequest<typeof MessagesRouteSchema>;
