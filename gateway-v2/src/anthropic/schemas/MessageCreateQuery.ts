import { Type, type Static } from 'typebox';

export const MessageBaseQuerySchema = Type.Object(
  { beta: Type.Optional(Type.Literal('true')) },
  { additionalProperties: false },
);

export type MessageBaseQuery = Static<typeof MessageBaseQuerySchema>;
