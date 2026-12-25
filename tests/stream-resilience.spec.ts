import { it, expect, vi } from 'vitest';
import { Readable } from 'node:stream';
import { setTimeout as delay } from 'node:timers/promises';
import { NhostConnection } from '../lib/index.js';
import { NhostMockClient } from '../lib/testing/index.js';
import {
  uploadStream,
  downloadStream,
  NhostFilePipe,
  withQuota,
  purgeFiles,
} from '../lib/storage/index.js';
import { NhostResilience } from '../lib/resilience/index.js';
const options = {
  maxBytes: 7,
  name: 'a.txt',
  type: 'text/plain',
  bucket: 'files',
};
const data = () => Readable.from([Buffer.from('abc'), Buffer.from('def')]);
it('validates input and transformed content before exposure', async () => {
  const policy = {
    maxBytes: 10,
    types: ['text/plain'],
    extensions: ['txt'],
    inspect: async (file: File) => (await file.text()) === 'abc',
  };
  const f = new File(['abc'], 'a.txt', { type: 'text/plain' });
  const pipe = new NhostFilePipe(policy);
  expect(await pipe.transform(f)).toBe(f);
  const transform = vi.fn(async () => f);
  const p2 = new NhostFilePipe({ ...policy, transform });
  expect(await p2.transform(f)).toBe(f);
  for (const file of [
    new File([], 'empty'),
    new File(['a'], 'x'),
    new File(['xyz'], 'a.txt', { type: 'text/plain' }),
    new File(['abc'], 'bad.exe', { type: 'text/plain' }),
    new File(['a'.repeat(11)], 'a.txt'),
  ])
    await expect(pipe.transform(file)).rejects.toThrow();
  transform.mockResolvedValueOnce(new File([], 'bad'));
  await expect(p2.transform(f)).rejects.toThrow();
});
it('streams binary multipart data, rejects unsafe input, truncation and invalid endpoints', async () => {
  const mock = new NhostMockClient();
  const root = await NhostConnection.connect('root', {
    jwt: mock.jwt,
    storageUrl: 'https://files.example/v1',
  });
  const ctx = await root.request(mock.request(await mock.session('a')));
  let encoded = '';
  const progress = vi.fn();
  const transport: typeof fetch = async (url, init) => {
    expect(String(url)).toBe('https://files.example/v1/files');
    expect(new Headers(init!.headers).get('authorization')).toBe(
      'Bearer ' + ctx.accessToken,
    );
    encoded = await new Response(init!.body).text();
    return Response.json({ processedFiles: [{ id: 'one' }] });
  };
  const up = (stream: Readable, o = {}) =>
    uploadStream(ctx, stream, { ...options, transport, progress, ...o });
  expect(await up(data())).toEqual({ processedFiles: [{ id: 'one' }] });
  expect(encoded).toContain('abcdef');
  expect(progress).toHaveBeenLastCalledWith(6);
  await expect(up(data(), { maxBytes: 2 })).rejects.toMatchObject({
    code: 'upload',
  });
  await expect(up(Readable.from([]))).rejects.toThrow();
  await expect(
    up(Object.assign(data(), { truncated: true })),
  ).rejects.toThrow();
  await expect(up(Readable.from(['text']))).rejects.toThrow();
  await expect(up(data(), { name: 'bad\r\n' })).rejects.toThrow();
  expect(() => downloadStream(ctx, '../bad')).toThrow();
  const d = await downloadStream(ctx, 'valid', {
    transport: async () => new Response('ok'),
    signal: AbortSignal.timeout(2000),
  });
  expect(await d.text()).toBe('ok');
  await expect(
    downloadStream({ ...ctx, user: undefined }, 'valid'),
  ).rejects.toThrow();
  for (const status of [204, 404])
    await expect(
      downloadStream(
        { ...ctx, accessToken: undefined, user: undefined },
        'valid',
        {
          transport: async () =>
            new Response(status === 204 ? null : 'bad', { status }),
        },
      ),
    ).rejects.toThrow();
  const bad = await NhostConnection.connect('other', {
    storageUrl: 'http://storage.example/v1',
  });
  await expect(
    downloadStream(await bad.request({ headers: {} }), 'abc'),
  ).rejects.toThrow();
});
it('settles quota reservations and deletes only claimed files', async () => {
  const commit = vi.fn(),
    release = vi.fn(),
    reserve = async () => ({ commit, release });
  expect(await withQuota(reserve, async () => 23)).toBe(23);
  expect(commit).toHaveBeenCalledWith(23);
  await expect(
    withQuota(reserve, async () => {
      throw Error('failed');
    }),
  ).rejects.toThrow('failed');
  expect(release).toHaveBeenCalledTimes(1);
  const mock = new NhostMockClient().reply(new Response(null, { status: 204 }));
  expect(
    await purgeFiles(
      { client: mock.client, tenant: 'demo', session: null },
      (async function* () {
        yield 'one';
      })(),
      AbortSignal.timeout(2000),
    ),
  ).toBe(1);
});
const config = {
  concurrency: 1,
  attempts: 2,
  timeoutMs: 1000,
  baseDelayMs: 1,
  failureThreshold: 1,
  resetMs: 10,
};
it('retries safe calls, limits concurrency, and reopens after a successful half-open probe', async () => {
  const r = new NhostResilience(config);
  const transport = vi
    .fn(async () => new Response('ok'))
    .mockResolvedValueOnce(new Response('bad', { status: 503 }));
  const send = r.wrap(transport);
  const first = send('https://example.com');
  await expect(send('https://example.com')).rejects.toThrow();
  expect((await first).ok).toBe(true);
  expect(transport).toHaveBeenCalledTimes(2);
  transport.mockResolvedValueOnce(new Response(null, { status: 503 }));
  expect(
    (await send(new Request('https://example.com', { method: 'POST' }))).status,
  ).toBe(503);
  expect(r.state().failures).toBe(1);
  await expect(send('https://example.com')).rejects.toThrow();
  await delay(12);
  expect((await send('https://example.com')).ok).toBe(true);
  transport.mockRejectedValueOnce(new TypeError('fetch failed'));
  await send('https://example.com', { method: 'HEAD' });
  r.onModuleDestroy();
  await expect(send('https://example.com')).rejects.toMatchObject({
    code: 'cancelled',
  });
});
it('distinguishes cancellation, errors, shutdown and timeouts', async () => {
  expect(() => new NhostResilience({ ...config, attempts: 99 })).toThrow();
  const r = new NhostResilience({ ...config, timeoutMs: 10 });
  await expect(
    r.wrap()('https://example.com', { signal: AbortSignal.abort() }),
  ).rejects.toMatchObject({ code: 'cancelled' });
  const slow = r.wrap(async (_url, init) => {
    await delay(100, undefined, { signal: init!.signal! });
    return new Response();
  });
  await expect(slow('https://example.com')).rejects.toMatchObject({
    code: 'timeout',
  });
  const send = new NhostResilience(config).wrap(async () => {
    throw new Error('test');
  });
  await expect(
    send('url', { method: 'POST', body: 'x' }),
  ).rejects.toMatchObject({ code: 'network' });
});
it('respects upstream Retry-After instead of immediately retrying', async () => {
  const send = vi.fn(
    async () =>
      new Response(null, { status: 429, headers: { 'Retry-After': '60' } }),
  );
  const response = await new NhostResilience(config).wrap(send)(
    'https://example.com',
  );
  expect(response.status).toBe(429);
  expect(send).toHaveBeenCalledTimes(1);
});
