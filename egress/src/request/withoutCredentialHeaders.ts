import type { OutgoingHttpHeaders } from 'node:http';
import { credentialHeaders } from '../policy/credentialHeaders.ts';

// Prevents a token the client found or was fed from acting as anyone. Expects lowercase names, as
// Node's parser gives them.
export function withoutCredentialHeaders(headers: OutgoingHttpHeaders): OutgoingHttpHeaders {
  const kept: OutgoingHttpHeaders = {};
  for (const [name, value] of Object.entries(headers)) {
    if (!credentialHeaders.includes(name)) {
      kept[name] = value;
    }
  }
  return kept;
}
