import type { ValidatedRequest } from "../../types/ValidatedRequest.ts";
import type { Simplify } from "type-fest";
import { MessageBaseHeadersSchema } from "./MessageBaseHeaders.ts";
import { MessageCreateParamsSchema } from "./MessageCreateParams.ts";
import { MessageBaseQuerySchema } from "./MessageCreateQuery.ts";

export const MessagesRouteSchema = {
  headers: MessageBaseHeadersSchema,
  querystring: MessageBaseQuerySchema,
  body: MessageCreateParamsSchema,
};

export type MessagesRequest = Simplify<
  ValidatedRequest<typeof MessagesRouteSchema>
>;
