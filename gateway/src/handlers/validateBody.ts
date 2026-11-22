import type { Context, MiddlewareHandler } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { validator } from 'hono/validator';
import type { Static, TSchema } from 'typebox';
import { Compile } from 'typebox/compile';
import type { GatewayEnv } from './types/GatewayEnv.ts';

// Hono's JSON body validator, which answers 400 to a body that isn't JSON. The body is logged at
// trace before its schema check, so a body the schema refuses is logged too. A refusal names each
// field that failed, never its value.
export function validateBody<const Schema extends TSchema>(
  schema: Schema,
): MiddlewareHandler<
  GatewayEnv,
  string,
  { in: { json: Static<Schema> }; out: { json: Static<Schema> } }
> {
  const compiledSchema = Compile(schema);

  return validator('json', (body: unknown, c: Context<GatewayEnv>): Static<Schema> => {
    c.var.logger.trace({ clientRequestBody: body }, 'client request body');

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
