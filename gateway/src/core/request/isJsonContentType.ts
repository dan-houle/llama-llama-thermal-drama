// application/json, with any parameters such as a charset. A web page can send text/plain, a form
// or multipart cross-origin without a preflight.
export function isJsonContentType(contentTypeHeader: string | undefined): boolean {
  const [mediaType = ''] = (contentTypeHeader ?? '').split(';', 1);
  return mediaType.trim().toLowerCase() === 'application/json';
}
