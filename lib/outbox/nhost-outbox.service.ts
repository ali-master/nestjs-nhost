import { randomUUID } from 'node:crypto';
import type {
  Delivery,
  NhostHandlerRegistry,
} from '../events/nhost-handler-registry.service.js';
import { check } from '../utils/nhost-error.util.js';
export interface Job {
  id: string;
  event: Delivery;
  attempt: number;
  status: 'pending' | 'running' | 'done' | 'dead';
  available: number;
  lease?: string;
}
export interface OutboxStore {
  insert(job: Job): Promise<boolean>;
  claim(now: number, until: number, lease: string): Promise<Job | undefined>;
  finish(job: Job): Promise<boolean>;
  replay(id: string): Promise<boolean>;
}
export const jobId = (event: Delivery) =>
  JSON.stringify([event.tenant, event.name, event.id]);
export class NhostOutbox {
  constructor(
    private readonly handlers: Pick<
      NhostHandlerRegistry,
      'options' | 'dispatch'
    >,
    private readonly store: OutboxStore,
    private readonly observe?: (metric: {
      name: string;
      state: Job['status'];
      attempt: number;
      durationMs: number;
    }) => void,
  ) {}
  /** Supply a transaction-bound store when the same transaction also writes business data. */
  async enqueue(event: Delivery, tx = this.store) {
    const id = this.handlers.options(event).unique
      ? jobId(event)
      : randomUUID();
    const inserted = await tx.insert({
      id,
      event: structuredClone(event),
      attempt: 0,
      available: Date.now(),
      status: 'pending',
    });
    return { inserted, id };
  }
  replay(id: string) {
    return this.store.replay(id);
  }
  /** Process one item. The application owns scheduling and concurrency. */
  async processOne(leaseMs = 30000) {
    check(Number.isSafeInteger(leaseMs) && leaseMs > 0, 'Invalid outbox lease');
    const start = Date.now();
    const job = await this.store.claim(start, start + leaseMs, randomUUID());
    if (!job) return false;
    let error: unknown;
    try {
      const { retry } = this.handlers.options(job.event);
      if (job.attempt > retry.attempts)
        throw new Error('Outbox retry limit exceeded after lease expiry');
      try {
        await this.handlers.dispatch(structuredClone(job.event));
        job.status = 'done';
      } catch (e) {
        error = e;
        job.status = job.attempt >= retry.attempts ? 'dead' : 'pending';
        job.available =
          Date.now() +
          Math.min(
            86400000,
            retry.delayMs *
              (retry.backoff === 'exponential' ? 2 ** (job.attempt - 1) : 1),
          );
      }
    } catch (e) {
      job.status = 'dead';
      error = e;
    }
    if (!(await this.store.finish(job))) throw new Error('Outbox lease lost');
    this.observe?.({
      name: job.event.name,
      state: job.status,
      attempt: job.attempt,
      durationMs: Date.now() - start,
    });
    return { id: job.id, status: job.status, error };
  }
}
