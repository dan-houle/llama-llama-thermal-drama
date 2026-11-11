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

const Megabytes = Type.Codec(
  Type.Refine(
    Type.String({ pattern: '^[0-9]{1,3}$' }),
    (value) => Number(value) >= 1 && Number(value) <= 100,
    () => 'must be a size in MB from 1 to 100',
  ),
)
  .Decode((value) => Number(value))
  .Encode((value) => String(value));

const Flag = Type.Codec(Type.Union([Type.Literal('0'), Type.Literal('1')]))
  .Decode((value) => value === '1')
  .Encode((value) => (value ? '1' : '0'));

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
  // required configs
  UPSTREAM_API_KEY: Type.String({ minLength: 1 }),

  // optional configs that have defaults
  GATEWAY_HOST: Type.Optional(Type.String({ minLength: 1 })),
  GATEWAY_PORT: Type.Optional(Port),
  GATEWAY_CLIENT_TOKEN: Type.Optional(Type.String({ minLength: 1 })),
  UPSTREAM_HOST: Type.Optional(Type.String({ minLength: 1 })),
  UPSTREAM_PORT: Type.Optional(Port),
  GATEWAY_MAX_BODY_MB: Type.Optional(Megabytes),
  GATEWAY_REWRITE_SYSTEM_MESSAGES: Type.Optional(Flag),
  GATEWAY_LOG_LEVEL: Type.Optional(LogLevel),
  GATEWAY_LOG_FILE: Type.Optional(Type.String({ minLength: 1 })),
});

export type Config = Required<StaticDecode<typeof ConfigSchema>>;
