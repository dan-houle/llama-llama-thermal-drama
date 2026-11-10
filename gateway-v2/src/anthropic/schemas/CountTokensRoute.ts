import type { Simplify } from "type-fest";
import type { ValidatedRequest } from "../../types/ValidatedRequest.ts";
import { MessageCountTokensParamsSchema } from "./ClaudeCodeCountTokensBody.ts";
import { MessageBaseHeadersSchema } from "./MessageBaseHeaders.ts";
import { MessageBaseQuerySchema } from "./MessageCreateQuery.ts";

export const CountTokensRouteSchema = {
  headers: MessageBaseHeadersSchema,
  querystring: MessageBaseQuerySchema,
  body: MessageCountTokensParamsSchema,
};

export type CountTokensRequest = Simplify<
  ValidatedRequest<typeof CountTokensRouteSchema>
>;
