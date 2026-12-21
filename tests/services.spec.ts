import { it, expect, vi } from 'vitest';
import { Readable } from 'node:stream';
import { HealthIndicatorService } from '@nestjs/terminus';
import { Registry } from 'prom-client';
import { FetchError } from '@nhost/nhost-js/fetch';
import { WebSocketServer } from 'ws';
import { useServer } from 'graphql-ws/use/ws';
import { createRequire } from 'node:module';
const { buildSchema }: typeof import('graphql') = createRequire(
  import.meta.url,
)('graphql');
import {
  NhostConnection,
  NhostRegistry,
  nhostError,
  NhostError,
  type Measurement,
} from '../lib/index.js';
import { NhostMockClient } from '../lib/testing/index.js';
import { NhostHealthIndicator } from '../lib/health/nhost-health.indicator.js';
import { tracedFetch } from '../lib/observability/nhost-telemetry.js';
import { nhostMetrics } from '../lib/observability/nhost-metrics.js';
import {
  NhostSubscriptions,
  partialData,
  formatNhostError,
} from '../lib/graphql/index.js';
import { uploadFile } from '../lib/utils/nhost-upload.util.js';

it('bounds binary uploads, zero length, truncated and invalid streams', async () => {
  for (const item of [
    new Blob(['abc'], { type: 'text/plain' }),
    Buffer.from('abc'),
    Readable.from(['a', Buffer.from('bc')]),
  ]) {
    const file = await uploadFile(item, 'doc', 3);
    expect(file.name).toBe('doc');
    expect(await file.text()).toBe('abc');
  }
  for (const item of [
    new Blob(['abc']),
    Buffer.from('abc'),
    Readable.from(['ab', 'c']),
    Object.assign(Readable.from([]), { truncated: true }),
  ])
    await expect(uploadFile(item, 'out', 2)).rejects.toMatchObject({
      code: 'upload',
    });
  expect((await uploadFile(new Uint8Array(), 'empty', 0)).size).toBe(0);
  await expect(uploadFile(Readable.from([42]), 'bad')).rejects.toThrow(
    TypeError,
  );
  await expect(uploadFile(new Blob(), 'bad', -1)).rejects.toThrow();
});

it('preserves partial data only after explicit validation and sanitizes upstream details', async () => {
  const m = new NhostMockClient().reply({
    data: { title: 'public' },
    errors: [{ message: 'sensitive' }],
  });
  const error = await m.client.graphql
    .request({ query: '{title}' })
    .catch((e: unknown) => e);
  const result = partialData(
    error,
    (x): x is { title: string } =>
      !!x &&
      typeof x === 'object' &&
      'title' in x &&
      typeof x.title === 'string',
  );
  expect(result.data?.title).toBe('public');
  expect(JSON.stringify(result)).not.toContain('sensitive');
  expect(() => partialData(error, (_x): _x is never => false)).toThrow();
  expect(formatNhostError(error).extensions.status).toBe(502);
  expect(
    nhostError(new FetchError({}, 404, new Headers()), 'storage').getStatus(),
  ).toBe(404);
  const e = new NhostError('upload');
  expect(nhostError(e)).toBe(e);
});

it('combines deadlines and cancellation with custom fetch and fixed metric labels', async () => {
  const registry = new Registry();
  const observe = nhostMetrics(registry),
    log = vi.fn();
  const wait = async (_url: string, options?: RequestInit) =>
    new Promise<Response>((_, reject) => {
      const signal = options!.signal!;
      if (signal.aborted) reject(signal.reason);
      else
        signal.addEventListener('abort', () => reject(signal.reason), {
          once: true,
        });
    });
  const c = await NhostConnection.connect('one', {
    timeoutMs: 20,
    fetch: wait,
    logger: { log },
    observe,
    correlationId: () => 'safe-id',
    configure: [
      ({ functions }) => functions.pushChainFunction(tracedFetch('functions')),
    ],
  });
  const { client } = await c.request({ headers: {} });
  await expect(
    client.functions.fetch('/slow', { signal: new AbortController().signal }),
  ).rejects.toMatchObject({ code: 'timeout' });
  await expect(
    client.functions.post('/slow', {}, { signal: AbortSignal.abort() }),
  ).rejects.toMatchObject({ code: 'cancelled' });
  expect(log).toHaveBeenCalledWith(
    expect.objectContaining({ requestId: 'safe-id', status: 0 }),
  );
  const metrics = await registry.metrics();
  expect(metrics).toContain('nhost_http_errors_total{service="functions"} 2');
  expect(metrics).not.toContain('safe-id');
});
it('uses only safe probes and reports unavailable endpoints', async () => {
  const registry = new NhostRegistry();
  const mock = new NhostMockClient();
  const events: Measurement[] = [];
  const client = await NhostConnection.connect('local', {
    fetch: mock.fetch,
    observe: (event) => events.push(event),
    configure: [
      ({ functions }) => functions.pushChainFunction(tracedFetch('functions')),
    ],
  });
  registry.add(client);
  const health = new NhostHealthIndicator(
    new HealthIndicatorService(),
    registry,
  );
  mock
    .reply('OK')
    .reply({ data: { __typename: 'query_root' } })
    .reply({ buildVersion: '1' })
    .reply({ ok: true })
    .reply({ message: 'secret' }, 500)
    .reply({}, 503);
  for (const service of ['auth', 'graphql', 'storage', 'functions'] as const) {
    expect(
      (await health.probe(service, 'local'))['local.' + service]?.status,
    ).toBe('up');
  }
  expect(mock.calls.map((c) => c[1]?.method)).toEqual([
    'GET',
    'POST',
    'GET',
    'GET',
  ]);
  for (const service of ['functions', 'graphql', 'auth'] as const) {
    const result = await health.probe(service, 'local');
    expect(result['local.' + service]?.status).toBe('down');
    expect(JSON.stringify(result)).not.toContain('secret');
  }
  expect(events).toHaveLength(7);
  expect((await health.probe('storage'))['default.storage']?.status).toBe(
    'down',
  );
  await expect(health.probe('graphql', 'local', 0)).rejects.toThrow();
});
it('reconnects a real local WebSocket subscription with fresh auth and disposes it', async () => {
  const server = new WebSocketServer({ host: '127.0.0.1', port: 0 });
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const address = server.address();
  if (typeof address === 'string' || !address)
    throw Error('Missing socket address');
  const auth: unknown[] = [];
  const running = useServer(
    {
      schema: buildSchema(
        'type Query{ ok:Boolean } type Subscription { count:Int! }',
      ),
      onConnect: (ctx) => {
        auth.push(ctx.connectionParams?.headers);
      },
      roots: {
        subscription: {
          async *count() {
            yield { count: auth.length };
            await new Promise((resolve) => setTimeout(resolve, 300));
          },
        },
      },
    },
    server,
  );
  const ws = new NhostSubscriptions(
    'ws://127.0.0.1:' + address.port,
    async () => String(auth.length + 1),
  );
  const stream = ws.client.iterate({ query: 'subscription { count }' });
  try {
    expect((await stream.next()).value).toMatchObject({ data: { count: 1 } });
    ws.renew();
    expect((await stream.next()).value).toMatchObject({ data: { count: 2 } });
    expect(auth).toEqual([
      { Authorization: 'Bearer 1' },
      { Authorization: 'Bearer 2' },
    ]);
  } finally {
    await stream.return?.();
    await ws.onModuleDestroy();
    await running.dispose();
  }
});

it('counts only failed responses and propagates transport errors after ending spans', async () => {
  const registry = new Registry();
  const observe = nhostMetrics(registry);
  observe({ service: 'storage', milliseconds: 12, status: 201 });
  observe({ service: 'storage', milliseconds: 5, status: 403 });
  expect(await registry.metrics()).toContain(
    'nhost_http_errors_total{service="storage"} 1',
  );
  const error = new TypeError('network');
  await expect(
    tracedFetch('graphql')(async () => {
      throw error;
    })('https://api.example'),
  ).rejects.toBe(error);
});
