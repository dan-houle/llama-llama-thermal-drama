import type { Context, MiddlewareHandler } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { validator } from 'hono/validator';
import type { Static, TSchema } from 'typebox';
import { Compile } from 'typebox/compile';
import type { GatewayEnv } from './types/GatewayEnv.ts';

// Hono's validator answers 400 to a body that isn't JSON. The body is logged before its check, so a
// refused body is logged too. A refusal names the fields that failed, never their values.
export function validateBody<const Schema extends TSchema>(
  schema: Schema,
): MiddlewareHandler<
  GatewayEnv,
  string,
  { in: { json: Static<Schema> }; out: { json: Static<Schema> } }
> {
  const compiledSchema = Compile(schema);

  return validator('json', (body: unknown, c: Context<GatewayEnv>): Static<Schema> => {
    c.var.logger.trace({ reqId: c.var.reqId, clientRequestBody: body }, 'client request body');

    if (!compiledSchema.Check(body)) {
      const message = compiledSchema
        .Errors(body)
        .map((error) => `body${error.instancePath} ${error.message}`)
        .join(', ');
      throw new HTTPException(400, { message });
    }

    return body;
  });
}
