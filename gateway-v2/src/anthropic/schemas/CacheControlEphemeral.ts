import { Type, type Static } from "typebox";

/**
 * @see: https://platform.claude.com/docs/en/api/typescript/messages#cache_control_ephemeral
 */
export const CacheControlEphemeralSchema = Type.Object(
  {
    type: Type.Literal("ephemeral"),
    ttl: Type.Optional(Type.Union([Type.Literal("5m"), Type.Literal("1h")])),
  },
  { additionalProperties: false },
);

export type CacheControlEphemeral = Static<typeof CacheControlEphemeralSchema>;
