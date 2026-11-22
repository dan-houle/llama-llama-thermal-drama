import type { MiddlewareHandler } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { validator } from 'hono/validator';
import type { Static, TSchema } from 'typebox';
import { Compile } from 'typebox/compile';
import type { GatewayEnv } from './types/GatewayEnv.ts';

// Hono's query validator, which gives each value as a string, and a name the client repeats as an
// array of its values. A refusal names each field that failed, never its value.
export function validateQuery<const Schema extends TSchema>(
  schema: Schema,
): MiddlewareHandler<
  GatewayEnv,
  string,
  { in: { query: Record<string, string | string[]> }; out: { query: Static<Schema> } }
> {
  const compiledSchema = Compile(schema);

  return validator('query', (query: unknown): Static<Schema> => {
    if (!compiledSchema.Check(query)) {
      const message = compiledSchema
        .Errors(query)
        .map((error) => `query${error.instancePath} ${error.message}`)
        .join(', ');
      throw new HTTPException(400, { message });
    }

    return query;
  });
}
