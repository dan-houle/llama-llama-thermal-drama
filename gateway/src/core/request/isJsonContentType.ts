// A web page can send text/plain, a form or multipart cross-origin without a preflight, so only
// application/json passes, with any parameters.
export function isJsonContentType(contentTypeHeader: string | undefined): boolean {
  const [mediaType = ''] = (contentTypeHeader ?? '').split(';', 1);
  return mediaType.trim().toLowerCase() === 'application/json';
}
