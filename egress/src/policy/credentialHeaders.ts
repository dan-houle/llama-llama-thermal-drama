// Headers that carry a credential, by Node's lowercase name. The proxy removes them from every
// request it sends and the logger redacts them, so a header a record shows redacted never went out.
export const credentialHeaders = ['authorization', 'proxy-authorization', 'cookie', 'x-api-key'];
