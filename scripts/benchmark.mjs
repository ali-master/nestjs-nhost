import { performance } from 'node:perf_hooks';
import { strict as assert } from 'node:assert';
import { NhostConnection } from '@usex/nestjs-nhost';
import { NhostMockClient } from '@usex/nestjs-nhost/testing';
import { cacheKey } from '@usex/nestjs-nhost/cache';
const n = 32;
const mock = new NhostMockClient();
const clients = await Promise.all(
  Array.from({ length: n }, (_, i) => mock.session('user-' + i)),
);
const connection = await NhostConnection.connect('load', { jwt: mock.jwt });
const times = [];
async function batch() {
  const keys = await Promise.all(
    clients.map(async (s, i) => {
      const start = performance.now();
      const request = mock.request(s);
      const ctx = await connection.request(request);
      assert.equal(ctx.user.id, 'user-' + i);
      assert.equal(await connection.request(request), ctx);
      const key = cacheKey('books', ctx, { limit: 20 });
      times.push(performance.now() - start);
      return key;
    }),
  );
  assert.equal(new Set(keys).size, n);
}
try {
  await batch();
  times.length = 0;
  const start = performance.now();
  for (let i = 0; i < 100; i++) await batch();
  const elapsed = performance.now() - start;
  times.sort((a, b) => a - b);
  const pct = (q) => Number(times[Math.floor(times.length * q)].toFixed(3));
  console.log(
    JSON.stringify({
      workload: 'local signed request and cache key',
      requests: times.length,
      concurrency: n,
      requestsPerSecond: Math.round((times.length * 1000) / elapsed),
      p50Ms: pct(0.5),
      p95Ms: pct(0.95),
      p99Ms: pct(0.99),
    }),
  );
} finally {
  await connection.onModuleDestroy();
}
