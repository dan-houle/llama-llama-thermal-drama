import type { Config } from '../ConfigSchema.ts';

export type AppConfig = Config & { UPSTREAM_KEY: string };
