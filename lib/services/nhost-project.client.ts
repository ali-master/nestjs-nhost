import {
  createNhostClient,
  createServerClient,
  type NhostClient,
} from '@nhost/nhost-js';
import { MemoryStorage } from '@nhost/nhost-js/session';

import type { ProjectOptions } from '../interfaces/nhost-project-options.interface.js';
import { credential, header } from '../utils/nhost-session.util.js';
import { verifier } from '../utils/nhost-jwt.util.js';
import type {
  NhostRequest,
  RequestLike,
} from '../interfaces/nhost-request.interface.js';
import { NhostError } from '../errors/nhost.error.js';
import { createClientOptions } from '../utils/nhost-client.util.js';

/** Stateless project configuration shared across requests. */
export class NhostProjectClient {
  readonly verify;
  readonly admin?: NhostClient;
  /** Construct the verifier and privileged client only for an opted-in project. */
  constructor(readonly options: ProjectOptions) {
    if (options.jwt) this.verify = verifier(options.jwt);
    if (options.admin)
      this.admin = createNhostClient({
        ...createClientOptions(options, 'admin'),
        storage: new MemoryStorage(),
      });
  }
  /** Bind verified credentials to a fresh server client with no implicit refresh. */
  async scope(request: RequestLike, tenant: string): Promise<NhostRequest> {
    const o = this.options;
    const storage = o.requestStorage?.(request) ?? new MemoryStorage();
    const existing = storage.get();
    const token = credential(request, o) ?? existing?.accessToken;
    const requested = header(request, 'x-hasura-role');
    if (existing && existing.accessToken !== token)
      throw new NhostError('session');
    if (token && !this.verify)
      throw new NhostError(
        'configuration',
        undefined,
        'Configure jwt before accepting access tokens',
      );
    const user = token ? await this.verify?.(token, requested) : undefined;
    if (!user && requested !== undefined) throw new NhostError('authorization');
    const client = createServerClient({
      ...createClientOptions(o, {
        requestId: o.correlationId?.(request),
        bearer: token,
        role: user?.role,
      }),
      storage,
    });
    return {
      tenant,
      user,
      accessToken: token,
      client,
      get session() {
        return client.getUserSession();
      },
    };
  }
}
