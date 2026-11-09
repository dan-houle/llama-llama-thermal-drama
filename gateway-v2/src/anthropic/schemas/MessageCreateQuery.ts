import { Type, type Static } from "typebox";

export const MessageCreateQuerySchema = Type.Object(
  { beta: Type.Optional(Type.Literal("true")) },
  { additionalProperties: false },
);

export type MessageCreateQuery = Static<typeof MessageCreateQuerySchema>;
