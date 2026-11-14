import { Type, type StaticDecode } from 'typebox';

const Port = Type.Codec(
  Type.Refine(
    Type.String({ pattern: '^[0-9]{1,5}$' }),
    (value) => Number(value) >= 1 && Number(value) <= 65535,
    () => 'must be a port from 1 to 65535',
  ),
)
  .Decode((value) => Number(value))
  .Encode((value) => String(value));

// pino's levels.
const LogLevel = Type.Union([
  Type.Literal('trace'),
  Type.Literal('debug'),
  Type.Literal('info'),
  Type.Literal('warn'),
  Type.Literal('error'),
  Type.Literal('fatal'),
]);

export const ConfigSchema = Type.Object({
  EGRESS_HOST: Type.Optional(Type.String({ minLength: 1 })),
  EGRESS_PORT: Type.Optional(Port),
  EGRESS_LOG_LEVEL: Type.Optional(LogLevel),
  EGRESS_LOG_FILE: Type.Optional(Type.String({ minLength: 1 })),
  EGRESS_CA_CERT: Type.Optional(Type.String({ minLength: 1 })),
});

export type Config = Required<StaticDecode<typeof ConfigSchema>>;
