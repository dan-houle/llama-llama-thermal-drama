import { Type, type Static } from "typebox";

// Claude Code adds ?beta=true. Nothing else may follow the path.
export const MessagesQuery = Type.Object(
  { beta: Type.Optional(Type.Literal("true")) },
  { additionalProperties: false },
);

export type MessagesQuery = Static<typeof MessagesQuery>;
