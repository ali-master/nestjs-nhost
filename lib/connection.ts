import {
  createNhostClient,
  createServerClient,
  withAdminSession,
  type NhostClient,
  type NhostClientOptions,
  type StoredSession,
} from '@nhost/nhost-js';
import { MemoryStorage } from '@nhost/nhost-js/session';
import type { ChainFunction } from '@nhost/nhost-js/fetch';
import type {
  NhostOptions,
  NhostRequest,
  ProjectOptions,
  RequestLike,
  Service,
} from './options.js';
import { check, NhostError, nhostError } from './errors.js';
import { credential, header, verifier } from './session.js';

const services = ['auth', 'graphql', 'storage', 'functions'] as const;
/** Check SDK routing before it can silently fall back to local defaults. */
function validate(o: ProjectOptions) {
  check(
    (o.subdomain === undefined && o.region === undefined) ||
      (o.region &&
        o.subdomain &&
        [o.region, o.subdomain].every((s) => /^[\w-]+$/.test(s))),
    'Set both subdomain and region or omit both',
  );
  for (const field of services) {
    const value = o[`${field}Url`];
    if (value === undefined) continue;
    const url = URL.parse(value);
    check(
      url &&
        ['https:', 'http:'].includes(url.protocol) &&
        !url.username &&
        !url.password &&
        !url.hash &&
        !url.search,
      'Expected an HTTP(S) service URL without credentials, query or fragment',
    );
  }
  check(
    o.timeoutMs === undefined ||
      (Number.isInteger(o.timeoutMs) &&
        o.timeoutMs >= 0 &&
        o.timeoutMs <= 2147483647),
    'Use a timeout from 0 to 2147483647 ms',
  );
  check(
    !o.admin || o.admin.adminSecret?.trim(),
    'Provide a non-empty admin secret',
  );
  check(!o.client || !o.clientFactory, 'Choose client or clientFactory');
}
/** Install the terminal transport after all SDK middleware. */
function transport(
  o: ProjectOptions,
  service: Service,
  base: URL,
  scoped: boolean,
  requestId?: string,
  bearer?: string,
  role?: string,
  admin = false,
): ChainFunction {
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
      if (!admin) {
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
/** Pass only SDK configuration to applications and factories. */
function sdk(
  o: ProjectOptions,
  request?: RequestLike,
  token?: string,
  role?: string,
  admin = false,
): NhostClientOptions {
  const { authUrl, storageUrl, graphqlUrl, functionsUrl, subdomain, region } =
    o;
  const id = request && o.correlationId?.(request);
  return {
    authUrl,
    storageUrl,
    graphqlUrl,
    functionsUrl,
    subdomain,
    region,
    configure: [
      ...(admin && o.admin ? [withAdminSession(o.admin)] : (o.configure ?? [])),
      (clients) => {
        for (const s of services) {
          const base = new URL(
            s === 'graphql' ? clients.graphql.url : clients[s].baseURL,
          );
          clients[s].pushChainFunction(
            transport(o, s, base, !!request, id, token, role, admin),
          );
        }
      },
    ],
  };
}
/** Stateless project configuration shared across requests. */
class Project {
  readonly verify;
  readonly admin?: NhostClient;
  /** Construct the verifier and privileged client only for an opted-in project. */
  constructor(readonly options: ProjectOptions) {
    if (options.jwt) this.verify = verifier(options.jwt);
    if (options.admin)
      this.admin = createNhostClient({
        ...sdk(options, undefined, undefined, undefined, true),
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
      ...sdk(o, request, token, user?.role),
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
/** Named project owner. Reuse trusted clients only, never authenticated request clients. */
export class NhostConnection {
  #default: Project;
  #cache = new Map<string, Project>();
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
    this.#default = new Project(options);
  }
  /** Initialize a trusted singleton with no user-session middleware by default. */
  static async connect(name: string, o: NhostOptions) {
    validate(o);
    const capacity = o.tenants?.capacity ?? 32;
    check(
      Number.isSafeInteger(capacity) && capacity >= 0,
      'Tenant capacity must be a non-negative integer',
    );
    for (const tenant of Object.values(o.tenants?.projects ?? {})) {
      validate(tenant);
      check(
        !tenant.client &&
          !tenant.clientFactory &&
          !tenant.dispose &&
          !tenant.storage,
        'Use named roots for singleton service clients and requestStorage for tenants',
      );
    }
    const options = { ...sdk(o), storage: o.storage ?? new MemoryStorage() };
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
    const project = this.#cache.get(tenant) ?? new Project(config);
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
  /** Reuse one verified scope across guards and providers for a single request object. */
  request(request: RequestLike): Promise<NhostRequest> {
    let pending = this.#requests.get(request);
    if (!pending) {
      const tenant = this.#options.tenants?.resolve(request);
      if (this.#options.tenants && !tenant) throw new NhostError('tenant');
      pending = this.#project(tenant).scope(request, tenant ?? this.name);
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
        ...sdk(project.options),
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
