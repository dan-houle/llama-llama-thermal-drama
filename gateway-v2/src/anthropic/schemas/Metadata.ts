import { Type, type Static } from 'typebox';

/**
 * Metadata
 *
 * Claude code sends a stringified JSON object in user_id with device_id,
 * account_uuid, and session_id
 *
 * @see: https://platform.claude.com/docs/en/api/typescript/messages/create#create.metadata
 */
export const MetadataSchema = Type.Object(
  { user_id: Type.Optional(Type.String({ maxLength: 512 })) },
  { additionalProperties: false },
);

export type Metadata = Static<typeof MetadataSchema>;
