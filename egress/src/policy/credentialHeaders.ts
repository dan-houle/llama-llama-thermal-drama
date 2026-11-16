// Lowercase, as Node gives header names. Each is removed from every request to a site and redacted
// in the log, so a header a line shows redacted never went out.
export const credentialHeaders = ['authorization', 'proxy-authorization', 'cookie', 'x-api-key'];
