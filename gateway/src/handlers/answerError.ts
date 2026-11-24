import { STATUS_CODES } from 'node:http';
import type { Context } from 'hono';
import { HTTPException } from 'hono/http-exception';
import type { GatewayEnv } from './types/GatewayEnv.ts';

export function answerError(err: Error, c: Context<GatewayEnv>): Response {
  const { logger, reqId } = c.var;

  if (err instanceof HTTPException) {
    const fields = {
      reqId,
      res: { statusCode: err.status },
      err: err.cause,
    };

    const message = err.message || (STATUS_CODES[err.status] ?? '');

    if (err.status >= 500) {
      logger.error(fields, message);
    } else {
      logger.info(fields, message);
    }

    const res = err.getResponse();

    return c.newResponse(res.body, res);
  }

  logger.error({ reqId, err }, 'request failed');

  return c.text('Internal Server Error', 500);
}
