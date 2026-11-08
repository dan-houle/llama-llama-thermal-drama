// Stand-ins for resolveIPv4, so tests choose where a name resolves.

export async function resolvesToPublic(): Promise<string[]> {
  return ["104.16.4.34", "104.16.5.34"];
}

export async function resolvesToPublicAndPrivate(): Promise<string[]> {
  return ["104.16.4.34", "10.1.2.3"];
}

export async function resolvesToLoopback(): Promise<string[]> {
  return ["127.0.0.1"];
}

export async function resolvesToPrivate(): Promise<string[]> {
  return ["10.1.2.3"];
}

export async function resolvesToLoopbackAndPrivate(): Promise<string[]> {
  return ["127.0.0.1", "10.1.2.3"];
}

export async function resolvesToNothing(): Promise<string[]> {
  return [];
}

export function throwingResolver(): Promise<string[]> {
  throw new Error("boom");
}
