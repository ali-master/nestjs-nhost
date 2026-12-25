import { it, expect, vi } from 'vitest';
import { Injectable } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  NhostEventsModule,
  NhostHandlerRegistry,
  OnNhostEvent,
  NhostRetry,
  NhostIdempotent,
  type Delivery,
} from '../lib/events/index.js';
import {
  NhostOutbox,
  postgresOutbox,
  type Job,
  type OutboxStore,
} from '../lib/outbox/index.js';
import { eventFixture, permissionMatrix } from '../lib/testing/index.js';
const event = { name: 'created', tenant: 't1', id: '42', payload: { id: 42 } };
@Injectable()
class Receiver {
  count = 0;
  @OnNhostEvent('created', (v) => !!v)
  @NhostIdempotent()
  @NhostRetry({ attempts: 2, delayMs: 0, backoff: 'exponential' })
  async process(_event: Delivery) {
    if (++this.count < 3) throw Error('temporary');
  }
  @OnNhostEvent('other', () => true)
  async other() {}
}
function memory() {
  const rows = new Map<string, Job>();
  const store: OutboxStore = {
    async insert(job) {
      if (rows.has(job.id)) return false;
      rows.set(job.id, job);
      return true;
    },
    async claim(now, until, lease) {
      const job = [...rows.values()].find(
        (j) => j.status === 'pending' && j.available <= now,
      );
      if (job) {
        job.attempt++;
        job.status = 'running';
        job.available = until;
        job.lease = lease;
        return structuredClone(job);
      }
    },
    async finish(job) {
      rows.set(job.id, job);
      return true;
    },
    async replay(id) {
      const job = rows.get(id)!;
      job.status = 'pending';
      job.attempt = 0;
      job.available = 0;
      return true;
    },
  };
  return store;
}
it('discovers singleton handlers, deduplicates deliveries, retries, dead-letters and replays', async () => {
  const app = await Test.createTestingModule({
    imports: [NhostEventsModule],
    providers: [Receiver],
  }).compile();
  await app.init();
  const registry = app.get(NhostHandlerRegistry);
  expect(registry.names().sort()).toEqual(['created', 'other']);
  const observe = vi.fn(),
    store = memory(),
    queue = new NhostOutbox(registry, store, observe);
  await expect(queue.enqueue({ ...event, payload: null })).rejects.toThrow();
  const { id } = await queue.enqueue(event, store);
  expect((await queue.enqueue(event)).inserted).toBe(false);
  expect(await queue.processOne()).toMatchObject({ status: 'pending' });
  expect(await queue.processOne()).toMatchObject({ status: 'dead' });
  expect(await queue.processOne()).toBe(false);
  await queue.replay(id);
  expect(await queue.processOne()).toMatchObject({ status: 'done' });
  expect(observe).toHaveBeenCalledTimes(3);
  expect((await queue.enqueue({ ...event, name: 'other' })).id).not.toBe(id);
  store.finish = async () => false;
  await expect(queue.processOne()).rejects.toThrow('lease');
  await expect(queue.processOne(0)).rejects.toThrow();
  expect(eventFixture(event, 'orders').event.data.new).toEqual(event.payload);
  await permissionMatrix(
    [{ client: true, allowed: true, label: 'user' }],
    async (v) => v,
  );
  await expect(
    permissionMatrix(
      [{ client: false, allowed: true, label: 'bad' }],
      async (v) => v,
    ),
  ).rejects.toThrow('bad');
  await app.close();
});
it('rejects duplicate event names', async () => {
  @Injectable()
  class Duplicate extends Receiver {}
  const app = await Test.createTestingModule({
    imports: [NhostEventsModule],
    providers: [Receiver, Duplicate],
  }).compile();
  await expect(app.init()).rejects.toThrow(/duplicate/);
});
it('uses fenced completion, SKIP LOCKED leases and explicit replay', async () => {
  const job: Job = {
    event,
    id: 'id',
    available: 1,
    attempt: 1,
    status: 'pending',
  };
  const query = vi.fn(async (_sql: string, _args: unknown[]) => ({
    rows: [job],
  }));
  const store = postgresOutbox(query);
  await store.insert(job);
  await store.claim(1, 2, 'lease');
  await store.finish(job);
  await store.replay(job.id);
  expect(query.mock.calls[1]![0]).toContain('SKIP LOCKED');
  expect(query.mock.calls[2]![0]).toContain('lease=$2');
  const worker = new NhostOutbox(
    {
      options: () => {
        throw Error('invalid');
      },
      dispatch: async () => {},
    },
    store,
  );
  expect(await worker.processOne()).toMatchObject({ status: 'dead' });
});
it('quarantines stale claims past the retry limit without repeating effects', async () => {
  const store = memory();
  const metrics = vi.fn();
  const dispatch = vi.fn();
  const handlers = {
    options: () => ({ unique: true, retry: { attempts: 1, delayMs: 1000 } }),
    dispatch,
  };
  await store.insert({
    id: 'stale',
    event,
    attempt: 1,
    status: 'pending',
    available: 0,
  });
  const worker = new NhostOutbox(handlers, store, metrics);
  expect(await worker.processOne()).toMatchObject({
    id: 'stale',
    status: 'dead',
  });
  expect(dispatch).not.toHaveBeenCalled();
  expect(metrics).toHaveBeenCalledWith(
    expect.objectContaining({ state: 'dead' }),
  );
});
