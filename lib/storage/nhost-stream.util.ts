import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import type { NhostRequest } from '../interfaces/nhost-request.interface.js';
import { NhostError } from '../errors/nhost.error.js';
import { check, nhostError } from '../utils/nhost-error.util.js';

export interface StreamOptions {
  signal?: AbortSignal;
  /** Explicit transport for observability or tests. */
  transport?: typeof fetch;
}
export interface StreamUpload extends StreamOptions {
  name: string;
  bucket: string;
  type: string;
  maxBytes: number;
  progress?: (bytes: number) => void;
}
async function send(
  ctx: NhostRequest,
  suffix: string,
  init: RequestInit & { duplex?: 'half' },
  options: StreamOptions,
) {
  const base = new URL(ctx.client.storage.baseURL);
  check(
    !base.username &&
      !base.password &&
      !base.search &&
      !base.hash &&
      (base.protocol === 'https:' ||
        (base.protocol === 'http:' &&
          ['127.0.0.1', 'localhost', '[::1]'].includes(base.hostname))),
    'Expected trusted HTTPS storage endpoint',
  );
  const headers = new Headers(init.headers);
  if (ctx.user && ctx.accessToken) {
    headers.set('authorization', 'Bearer ' + ctx.accessToken);
    headers.set('x-hasura-role', ctx.user.role);
  } else if (ctx.user || ctx.accessToken)
    throw new NhostError('authentication');
  const target = base.href.replace(/\/$/, '') + '/files' + suffix;
  try {
    const result = await (options.transport ?? fetch)(target, {
      ...init,
      headers,
      signal: options.signal ?? AbortSignal.timeout(60000),
      redirect: 'error',
    });
    if (!result.ok || !result.body) {
      await result.body?.cancel();
      throw new NhostError('storage', result.status);
    }
    return result;
  } catch (e) {
    throw nhostError(e, 'storage');
  }
}
/** Single-file streaming multipart upload to the Storage REST endpoint. */
export async function uploadStream(
  ctx: NhostRequest,
  source: Readable,
  options: StreamUpload,
) {
  const { name, bucket, type, maxBytes, progress } = options;
  check(
    /^[\w.-]{1,120}$/.test(bucket) &&
      /^[\w.-]{1,220}$/.test(name) &&
      !['.', '..'].includes(name) &&
      /^[\w.+-]+\/[\w.+-]+$/.test(type) &&
      Number.isSafeInteger(maxBytes) &&
      maxBytes > 0,
    'Invalid upload options',
  );
  const boundary = 'nhost-' + randomUUID();
  let failure: unknown;
  async function* multipart() {
    yield Buffer.from(
      '--' +
        boundary +
        '\r\nContent-Disposition: form-data; name="bucket-id"\r\n\r\n' +
        bucket +
        '\r\n--' +
        boundary +
        '\r\nContent-Disposition: form-data; name="file[]"; filename="' +
        name +
        '"\r\nContent-Type: ' +
        type +
        '\r\n\r\n',
    );
    let bytes = 0;
    try {
      for await (const part of source) {
        if (
          !(part instanceof Uint8Array) ||
          (bytes += part.byteLength) > maxBytes
        )
          throw new NhostError('upload');
        yield part;
        progress?.(bytes);
      }
      if (!bytes || ('truncated' in source && source.truncated))
        throw new NhostError('upload');
      yield Buffer.from('\r\n--' + boundary + '--\r\n');
    } catch (e) {
      failure = nhostError(e, 'upload');
      throw failure;
    }
  }
  try {
    const result = await send(
      ctx,
      '',
      {
        method: 'POST',
        duplex: 'half',
        headers: {
          'content-type': 'multipart/form-data; boundary=' + boundary,
        },
        body: Readable.toWeb(Readable.from(multipart())) as ReadableStream,
      },
      options,
    );
    return (await result.json()) as { processedFiles?: Array<{ id: string }> };
  } catch (e) {
    throw failure ?? nhostError(e, 'storage');
  } finally {
    source.destroy();
  }
}
/** Return the native response for streaming to a client. Consume or cancel the body. */
export function downloadStream(
  ctx: NhostRequest,
  id: string,
  options: StreamOptions = {},
) {
  check(/^[a-zA-Z0-9_-]+$/.test(id), 'Invalid file id');
  return send(ctx, '/' + id, {}, options);
}
/** Reserve atomically in the application, release on failure and reconcile actual size on success. */
export async function withQuota<T>(
  reserve: () => Promise<{
    commit: (data: T) => Promise<void>;
    release: () => Promise<void>;
  }>,
  upload: () => Promise<T>,
) {
  const lease = await reserve();
  let result: T;
  try {
    result = await upload();
  } catch (e) {
    await lease.release();
    throw e;
  }
  await lease.commit(result);
  return result;
}
/** The application must atomically claim expired, unreferenced files before yielding their IDs. */
export async function purgeFiles(
  ctx: NhostRequest,
  claimed: AsyncIterable<string>,
  signal?: AbortSignal,
) {
  let count = 0;
  for await (const id of claimed) {
    signal?.throwIfAborted();
    check(/^[a-zA-Z0-9_-]+$/.test(id), 'Invalid file id');
    await ctx.client.storage.deleteFile(id, { signal });
    count++;
  }
  return count;
}
