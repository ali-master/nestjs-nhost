import { createHash } from 'node:crypto';
import type { NhostRequest } from '../interfaces/nhost-request.interface.js';
import { check } from '../utils/nhost-error.util.js';
/** Use a distinct operation namespace for each application and project. Only JSON inputs. */
export function cacheKey(
  namespace: string,
  request: NhostRequest,
  variables: unknown,
) {
  check(
    namespace && (!request.user || request.accessToken),
    'Missing cache authorization scope',
  );
  return (
    'nhost:' +
    createHash('sha256')
      .update(
        JSON.stringify([
          namespace,
          request.tenant,
          request.user?.id,
          request.user?.role,
          request.accessToken,
          variables,
        ]),
      )
      .digest('hex')
  );
}
/** Request-local microtask batching, including duplicate keys. */
export function batchLoader<K, V>(
  batch: (keys: readonly K[]) => Promise<readonly V[]>,
) {
  const cache = new Map<K, Promise<V>>();
  const pending = new Map<
    K,
    { resolve: (value: V) => void; reject: (reason: unknown) => void }
  >();
  async function flush() {
    const jobs = [...pending];
    pending.clear();
    try {
      const values = await batch(jobs.map(([k]) => k));
      check(
        values.length === jobs.length,
        'Batch must return one value per key',
      );
      jobs.forEach(([, p], i) => p.resolve(values[i]!));
    } catch (e) {
      for (const [k, p] of jobs) {
        cache.delete(k);
        p.reject(e);
      }
    }
  }
  return (key: K) => {
    let p = cache.get(key);
    if (!p) {
      p = new Promise<V>((resolve, reject) => {
        if (!pending.size) queueMicrotask(flush);
        pending.set(key, { resolve, reject });
      });
      cache.set(key, p);
    }
    return p;
  };
}
