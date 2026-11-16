import type { ParsedConnectTarget } from './types/ParsedConnectTarget.ts';

const PORT_PATTERN = /^[0-9]{1,5}$/;

export function parseConnectTarget(connectTarget: string): ParsedConnectTarget | null {
  const colon = connectTarget.lastIndexOf(':');
  if (colon <= 0) {
    return null;
  }
  const host = connectTarget.slice(0, colon);
  const portText = connectTarget.slice(colon + 1);
  const port = Number(portText);
  if (!PORT_PATTERN.test(portText) || port < 1 || port > 65535) {
    return null;
  }
  return { host, port };
}
