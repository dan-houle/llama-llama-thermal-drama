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

const Seconds = Type.Codec(
  Type.Refine(
    Type.String({ pattern: '^[0-9]{1,4}$' }),
    (value) => Number(value) >= 1 && Number(value) <= 3600,
    () => 'must be a number of seconds from 1 to 3600',
  ),
)
  .Decode((value) => Number(value))
  .Encode((value) => String(value));

const ConnectionCount = Type.Codec(
  Type.Refine(
    Type.String({ pattern: '^[0-9]{1,4}$' }),
    (value) => Number(value) >= 1 && Number(value) <= 4096,
    () => 'must be a number from 1 to 4096',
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
  EGRESS_MAX_CONNECTIONS: Type.Optional(ConnectionCount),
  EGRESS_HANDSHAKE_SECONDS: Type.Optional(Seconds),
  EGRESS_REQUEST_HEAD_SECONDS: Type.Optional(Seconds),
  EGRESS_TUNNEL_IDLE_SECONDS: Type.Optional(Seconds),
  EGRESS_SITE_IDLE_SECONDS: Type.Optional(Seconds),
  EGRESS_LOG_LEVEL: Type.Optional(LogLevel),
  EGRESS_LOG_FILE: Type.Optional(Type.String({ minLength: 1 })),
  EGRESS_CA_CERT: Type.Optional(Type.String({ minLength: 1 })),
});

export type Config = Required<StaticDecode<typeof ConfigSchema>>;
