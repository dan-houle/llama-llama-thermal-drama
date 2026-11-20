import { Type, type StaticDecode } from 'typebox';

// A whole number from min to max, written in plain digits. The description names it in the error.
function integerBetween(min: number, max: number, description: string) {
  return Type.Codec(
    Type.Refine(
      Type.String({ pattern: '^[0-9]+$' }),
      (value) => Number(value) >= min && Number(value) <= max,
      () => `must be ${description} from ${min} to ${max}`,
    ),
  )
    .Decode((value) => Number(value))
    .Encode((value) => String(value));
}

const Port = integerBetween(1, 65535, 'a port');
const Seconds = integerBetween(1, 3600, 'a number of seconds');
const ConnectionCount = integerBetween(1, 4096, 'a number');

// The Logger's levels.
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
  EGRESS_STDOUT_LOG_LEVEL: Type.Optional(LogLevel),
  EGRESS_LOG_FILE: Type.Optional(Type.String({ minLength: 1 })),
  EGRESS_CA_CERT: Type.Optional(Type.String({ minLength: 1 })),
  EGRESS_ALLOWLIST_FILE: Type.Optional(Type.String({ minLength: 1 })),
});

export type Config = Required<StaticDecode<typeof ConfigSchema>>;
