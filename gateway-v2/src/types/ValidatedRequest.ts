import type {
  FastifyRequest,
  FastifySchema,
  RawRequestDefaultExpression,
  RawServerDefault,
  RouteGenericInterface,
} from "fastify";
import type { TypeBoxTypeProvider } from "@fastify/type-provider-typebox";

// A request typed from its route's schema, for a handler declared apart from
// the route. Pass the same schema object the route uses: TypeScript doesn't
// check the two match. The types hold only once Fastify has validated the
// request, so not in an onRequest hook. The arguments before Schema are
// Fastify's defaults, there because generics are positional.
export type ValidatedRequest<Schema extends FastifySchema> = FastifyRequest<
  RouteGenericInterface,
  RawServerDefault,
  RawRequestDefaultExpression,
  Schema,
  TypeBoxTypeProvider
>;
