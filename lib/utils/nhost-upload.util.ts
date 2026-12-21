import type { Readable } from 'node:stream';

import { check } from './nhost-error.util.js';
import { NhostError } from '../errors/nhost.error.js';

/** Enforce a byte ceiling during multipart conversion, including unknown-length streams. */
export async function uploadFile(
  source: Blob | Uint8Array | Readable,
  name: string,
  limit = 8 * 1024 * 1024,
  type?: string,
): Promise<File> {
  check(Number.isSafeInteger(limit) && limit >= 0, 'Set an integer byte limit');
  const parts: BlobPart[] = [];
  let size = 0;
  if (source instanceof Blob) {
    size = source.size;
    parts.push(source);
  } else if (source instanceof Uint8Array) {
    size = source.byteLength;
    if (size <= limit) parts.push(new Uint8Array(source));
  } else {
    for await (const chunk of source) {
      const bytes: unknown = chunk;
      if (typeof bytes !== 'string' && !(bytes instanceof Uint8Array))
        throw new TypeError('Expected a binary stream');
      const data =
        typeof bytes === 'string' ? new TextEncoder().encode(bytes) : bytes;
      size += data.byteLength;
      if (size > limit) throw new NhostError('upload');
      parts.push(new Uint8Array(data));
    }
    if ('truncated' in source && source.truncated)
      throw new NhostError('upload');
  }
  if (size > limit) throw new NhostError('upload');
  return new File(parts, name, {
    type:
      type ??
      (source instanceof Blob ? source.type : 'application/octet-stream'),
  });
}
