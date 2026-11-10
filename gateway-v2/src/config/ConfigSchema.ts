import { Type, type StaticDecode } from "typebox";

const Port = Type.Codec(
  Type.Refine(
    Type.String({ pattern: "^[0-9]{1,5}$" }),
    (value) => Number(value) >= 1 && Number(value) <= 65535,
    () => "must be a port from 1 to 65535",
  ),
)
  .Decode((value) => Number(value))
  .Encode((value) => String(value));

const Megabytes = Type.Codec(
  Type.Refine(
    Type.String({ pattern: "^[0-9]{1,4}$" }),
    (value) => Number(value) >= 1 && Number(value) <= 1024,
    () => "must be a size in MB from 1 to 1024",
  ),
)
  .Decode((value) => Number(value))
  .Encode((value) => String(value));

const Flag = Type.Codec(Type.Union([Type.Literal("0"), Type.Literal("1")]))
  .Decode((value) => value === "1")
  .Encode((value) => (value ? "1" : "0"));

// pino's levels.
const LogLevel = Type.Union([
  Type.Literal("trace"),
  Type.Literal("debug"),
  Type.Literal("info"),
  Type.Literal("warn"),
  Type.Literal("error"),
  Type.Literal("fatal"),
]);

// Partial since these all have defaults
export const ConfigSchema = Type.Partial(
  Type.Object({
    GATEWAY_PORT: Port,
    GATEWAY_CLIENT_TOKEN: Type.String({ minLength: 1 }),
    UPSTREAM_HOST: Type.String({ minLength: 1 }),
    UPSTREAM_PORT: Port,
    UPSTREAM_KEY_FILE: Type.String({ minLength: 1 }),
    GATEWAY_MAX_BODY_MB: Megabytes,
    GATEWAY_REWRITE_SYSTEM_MESSAGES: Flag,
    GATEWAY_LOG_LEVEL: LogLevel,
  }),
);

export type Config = Readonly<Required<StaticDecode<typeof ConfigSchema>>>;
