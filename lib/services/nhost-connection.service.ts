import {
  createNhostClient,
  createServerClient,
  type StoredSession,
  type NhostClient,
} from '@nhost/nhost-js';
import { NhostSessionService } from '../session/nhost-session.service.js';
import { MemoryStorage } from '@nhost/nhost-js/session';

import type { NhostOptions } from '../interfaces/nhost-module-options.interface.js';
import { validateOptions } from '../utils/nhost-options.util.js';
import { nhostError } from '../utils/nhost-error.util.js';
import { NhostProjectClient } from './nhost-project.client.js';
import type {
  NhostRequest,
  RequestLike,
} from '../interfaces/nhost-request.interface.js';
import { NhostError } from '../errors/nhost.error.js';
import { createClientOptions } from '../utils/nhost-client.util.js';

/** Named project owner. Reuse trusted clients only, never authenticated request clients. */
export class NhostConnection {
  #default: NhostProjectClient;
  #cache = new Map<string, NhostProjectClient>();
  #requests = new WeakMap<RequestLike, Promise<NhostRequest>>();
  #refreshing = new Map<string, Promise<StoredSession>>();
  #options: NhostOptions;
  readonly context;
  /** Construct through the module provider or use connect for standalone work. */
  private constructor(
    readonly name: string,
    options: NhostOptions,
    readonly client: NhostClient,
  ) {
    this.#options = options;
    this.context = options.context;
    this.#default = new NhostProjectClient(options);
  }
  /** Initialize a trusted singleton with no user-session middleware by default. */
  static async connect(name: string, o: NhostOptions) {
    validateOptions(o);
    const options = {
      ...createClientOptions(o),
      storage: o.storage ?? new MemoryStorage(),
    };
    const client =
      o.client ??
      (await o.clientFactory?.(options)) ??
      createNhostClient(options);
    return new NhostConnection(name, o, client);
  }
  /** Resolve only trusted project entries and bound retained JWKS and admin clients by LRU. */
  #project(tenant?: string) {
    if (tenant === undefined) return this.#default;
    const tenants = this.#options.tenants;
    if (!tenants || !tenant || !Object.hasOwn(tenants.projects, tenant))
      throw new NhostError('tenant');
    const config = tenants.projects[tenant];
    if (!config) throw new NhostError('tenant');
    const project = this.#cache.get(tenant) ?? new NhostProjectClient(config);
    this.#cache.delete(tenant);
    this.#cache.set(tenant, project);
    if (this.#cache.size > (tenants.capacity ?? 32))
      this.#cache.delete(this.#cache.keys().next().value!);
    return project;
  }
  /** Resolve a privileged provider only for explicitly configured trusted callers. */
  admin(tenant?: string) {
    const client = this.#project(tenant).admin;
    if (!client)
      throw new NhostError(
        'configuration',
        undefined,
        'Enable admin on this project before injecting it',
      );
    return client;
  }
  /** Session storage is strictly scoped to the registered connection and tenant. */
  sessions(tenant?: string) {
    this.#project(tenant);
    if (!this.#options.session || (this.#options.tenants && !tenant))
      throw new NhostError('configuration');
    return new NhostSessionService(
      JSON.stringify([this.name, tenant]),
      this.#options.session,
      (token) => this.rotate(token, tenant),
    );
  }
  /** Reuse one verified scope across guards and providers for a single request object. */
  request(request: RequestLike): Promise<NhostRequest> {
    let pending = this.#requests.get(request);
    if (!pending) {
      const tenant = this.#options.tenants?.resolve(request);
      if (this.#options.tenants && !tenant) throw new NhostError('tenant');
      const project = this.#project(tenant);
      const handle = this.#options.session?.resolve(request);
      pending =
        handle === undefined
          ? project.scope(request, tenant ?? this.name)
          : this.sessions(tenant)
              .read(handle)
              .then((session) =>
                project.scope(request, tenant ?? this.name, session),
              );
      this.#requests.set(request, pending);
    }
    return pending;
  }
  /** Coalesce simultaneous rotations per tenant and refresh token. Persist via compare-and-swap at the caller. */
  async rotate(refreshToken: string, tenant?: string) {
    if (!refreshToken) throw new NhostError('session');
    const project = this.#project(tenant);
    const key = JSON.stringify([tenant, refreshToken]);
    let pending = this.#refreshing.get(key);
    if (!pending) {
      const client = createServerClient({
        ...createClientOptions(project.options),
        storage: new MemoryStorage(),
      });
      pending = client.auth
        .refreshToken({ refreshToken })
        .then(({ body }) => {
          client.sessionStorage.set(body);
          const session = client.getUserSession();
          if (!session) throw new NhostError('session');
          return session;
        })
        .catch((e: unknown) => {
          throw nhostError(e, 'session');
        })
        .finally(() => this.#refreshing.delete(key));
      this.#refreshing.set(key, pending);
    }
    return structuredClone(await pending);
  }
  /** Release application-owned resources when Nest tears down the connection. */
  async onModuleDestroy() {
    this.#cache.clear();
    await this.#options.dispose?.(this.client);
  }
}
