// A name's IPv4 addresses.
export type Resolver = (host: string) => Promise<string[]>;
