import { setTimeout as wait } from 'node:timers/promises';
import { NhostError } from '../errors/nhost.error.js';
import { check, nhostError } from '../utils/nhost-error.util.js';

export interface ResilienceOptions {
  attempts: number;
  timeoutMs: number;
  failureThreshold: number;
  resetMs: number;
  concurrency: number;
  baseDelayMs: number;
}
/** Use one instance per upstream failure domain. No implicit replay of mutations or streamed bodies. */
export class NhostResilience {
  private failures = 0;
  private openUntil = 0;
  private active = 0;
  private probing = false;
  private generation = 0;
  private stop = new AbortController();
  constructor(private readonly options: ResilienceOptions) {
    check(
      [
        options.attempts,
        options.timeoutMs,
        options.failureThreshold,
        options.resetMs,
        options.concurrency,
        options.baseDelayMs,
      ].every((n) => Number.isSafeInteger(n) && n > 0 && n <= 2147483647) &&
        options.attempts <= 10,
      'Invalid resilience policy',
    );
  }
  state() {
    return {
      active: this.active,
      failures: this.failures,
      openUntil: this.openUntil,
      probing: this.probing,
    };
  }
  wrap(transport: typeof fetch = fetch): typeof fetch {
    return async (url, init = {}) => {
      const o = this.options;
      if (
        this.active >= o.concurrency ||
        this.openUntil > Date.now() ||
        this.probing
      )
        throw new NhostError('network');
      const probe = this.openUntil > 0;
      this.probing = probe;
      const epoch = this.generation;
      this.active++;
      const request = url instanceof Request ? url : undefined;
      const method = (init.method ?? request?.method ?? 'GET').toUpperCase();
      const source = init.signal ?? request?.signal;
      const timeout = AbortSignal.timeout(o.timeoutMs);
      const signal = AbortSignal.any([
        this.stop.signal,
        timeout,
        ...(source ? [source] : []),
      ]);
      const max =
        !probe &&
        !init.body &&
        !request?.body &&
        ['GET', 'HEAD'].includes(method)
          ? o.attempts
          : 1;
      let failed = true;
      try {
        for (let attempt = 1; ; attempt++) {
          signal.throwIfAborted();
          try {
            const response = await transport(url, { ...init, signal });
            failed = [408, 429, 500, 502, 503, 504].includes(response.status);
            // A caller can schedule a later retry according to the server's own deadline.
            if (
              !failed ||
              attempt >= max ||
              response.headers.has('retry-after')
            )
              return response;
            await response.body?.cancel();
          } catch (e) {
            if (signal.aborted || attempt >= max || !(e instanceof TypeError))
              throw e;
          }
          await wait(
            Math.floor(
              Math.random() *
                Math.min(30000, o.baseDelayMs * 2 ** (attempt - 1)),
            ),
            undefined,
            { signal },
          );
        }
      } catch (e) {
        if (source?.aborted || this.stop.signal.aborted)
          throw new NhostError('cancelled');
        throw nhostError(timeout.aborted ? timeout.reason : e);
      } finally {
        this.active--;
        if (probe) this.probing = false;
        if (epoch === this.generation && !source?.aborted) {
          if (!failed) {
            this.failures = 0;
            this.openUntil = 0;
          } else if (++this.failures >= o.failureThreshold) {
            this.generation++;
            this.openUntil = Date.now() + o.resetMs;
          }
        }
      }
    };
  }
  onModuleDestroy() {
    this.stop.abort();
  }
}
