import type { MiddlewareHandler } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { validator } from 'hono/validator';
import type { Static, TSchema } from 'typebox';
import { Compile } from 'typebox/compile';
import type { GatewayEnv } from './types/GatewayEnv.ts';

// Hono's header validator, which gives each header as a string, under a lowercase name. A refusal
// names each field that failed, never its value.
export function validateHeaders<const Schema extends TSchema>(
  schema: Schema,
): MiddlewareHandler<
  GatewayEnv,
  string,
  { in: { header: Record<string, string> }; out: { header: Static<Schema> } }
> {
  const compiledSchema = Compile(schema);

  return validator('header', (headers: unknown): Static<Schema> => {
    if (!compiledSchema.Check(headers)) {
      const message = compiledSchema
        .Errors(headers)
        .map((error) => `headers${error.instancePath} ${error.message}`)
        .join(', ');
      throw new HTTPException(400, { message });
    }

    return headers;
  });
}
