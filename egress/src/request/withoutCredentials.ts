import type { OutgoingHttpHeaders } from 'node:http';
import { credentialHeaders } from '../policy/credentialHeaders.ts';

// A copy of the headers without credentials, so a token the client found or was fed can't act as
// anyone. Header names are lowercase, as Node's parser gives them.
export function withoutCredentials(headers: OutgoingHttpHeaders): OutgoingHttpHeaders {
  const kept: OutgoingHttpHeaders = {};
  for (const [name, value] of Object.entries(headers)) {
    if (!credentialHeaders.includes(name)) {
      kept[name] = value;
    }
  }
  return kept;
}
