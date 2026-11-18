// Node removes chunk framing, but leaves all other transfer codings in the body.
export function hasSupportedTransferEncoding(value: string | undefined): boolean {
  if (value === undefined) {
    return true;
  }
  return value.replace(/^[\t ]+|[\t ]+$/g, '').toLowerCase() === 'chunked';
}
