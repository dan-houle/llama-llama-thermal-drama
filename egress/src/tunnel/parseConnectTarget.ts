import type { ConnectTarget } from './types/ConnectTarget.ts';

const PORT = /^[0-9]{1,5}$/;

// A CONNECT request line's host:port, or null if it isn't one.
export function parseConnectTarget(target: string): ConnectTarget | null {
  const colon = target.lastIndexOf(':');
  if (colon <= 0) {
    return null;
  }
  const host = target.slice(0, colon);
  const portText = target.slice(colon + 1);
  const port = Number(portText);
  if (!PORT.test(portText) || port < 1 || port > 65535) {
    return null;
  }
  return { host, port };
}
