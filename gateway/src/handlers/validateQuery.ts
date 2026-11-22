import type { MiddlewareHandler } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { validator } from 'hono/validator';
import type { Static, TSchema } from 'typebox';
import { Compile } from 'typebox/compile';
import type { GatewayEnv } from './types/GatewayEnv.ts';

// A refusal names the fields that failed, never their values.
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
