import type { Config } from '../ConfigSchema.ts';

// The config from the environment, plus llama-server's key, which main.ts
// reads from UPSTREAM_KEY_FILE.
export type AppConfig = Config & { UPSTREAM_KEY: string };
