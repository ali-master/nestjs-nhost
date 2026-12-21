import type { ChainFunction } from '@nhost/nhost-js/fetch';

import type {
  ProjectOptions,
  Service,
} from '../interfaces/nhost-project-options.interface.js';
import { NhostError } from '../errors/nhost.error.js';
import { nhostError } from './nhost-error.util.js';

/** Each SDK client is a singleton service, a privileged client or one request. */
export type ClientScope =
  'service' | 'admin' | { requestId?: string; bearer?: string; role?: string };

/** Install the terminal transport after all SDK middleware. */
export function createTransport(
  o: ProjectOptions,
  service: Service,
  base: URL,
  scope: ClientScope,
): ChainFunction {
  const scoped = typeof scope === 'object';
  const { requestId, bearer, role } = scoped ? scope : {};
  return (next) =>
    async (url, init = {}) => {
      const target = URL.parse(url);
      if (
        !target ||
        target.origin !== base.origin ||
        target.username ||
        target.password ||
        !(
          target.pathname === base.pathname ||
          target.pathname.startsWith(base.pathname.replace(/\/$/, '') + '/')
        )
      )
        throw new NhostError('authorization');
      const start = performance.now();
      const headers = new Headers(init.headers);
      if (scope !== 'admin') {
        if (
          headers.has('x-hasura-admin-secret') ||
          headers.has('x-hasura-access-key')
        )
          throw new NhostError('authorization');
        if (scoped && !role && headers.has('x-hasura-role'))
          throw new NhostError('authorization');
        if (bearer) {
          if (
            headers.has('authorization') &&
            headers.get('authorization') !== 'Bearer ' + bearer
          )
            throw new NhostError('authorization');
          headers.set('authorization', 'Bearer ' + bearer);
        }
        if (role) {
          if (
            headers.has('x-hasura-role') &&
            headers.get('x-hasura-role') !== role
          )
            throw new NhostError('authorization');
          headers.set('x-hasura-role', role);
        }
      }
      if (requestId) headers.set('x-request-id', requestId);
      const deadline = o.timeoutMs
        ? AbortSignal.timeout(o.timeoutMs)
        : undefined;
      const signal =
        deadline && init.signal
          ? AbortSignal.any([deadline, init.signal])
          : (deadline ?? init.signal);
      let status = 0;
      try {
        const response = await (o.fetch ?? next)(url, {
          ...init,
          headers,
          signal,
          redirect: 'error',
        });
        status = response.status;
        return response;
      } catch (e) {
        throw nhostError(e);
      } finally {
        const event = {
          service,
          status,
          milliseconds: performance.now() - start,
          requestId,
        };
        o.observe?.(event);
        o.logger?.log(event);
      }
    };
}
