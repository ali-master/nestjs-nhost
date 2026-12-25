import type { NhostRegistry } from '../services/nhost-registry.service.js';
import { NHOST_SERVICES } from '../nhost.constants.js';
import { validateOptions } from '../utils/nhost-options.util.js';
import type { NhostOptions } from '../interfaces/nhost-module-options.interface.js';
import { check } from '../utils/nhost-error.util.js';
import { verifier } from '../utils/nhost-jwt.util.js';
import { AUTH_MODE, AUTH_ROLES } from '../auth/nhost-auth.constants.js';
import { type DiscoveryService, MetadataScanner } from '@nestjs/core';
import type { Type } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants.js';

/** Configuration lint. Never logs connection options. */
export function validateProject(options: NhostOptions, production = false) {
  validateOptions(options);
  if (options.jwt) verifier(options.jwt);
  if (production) {
    check(
      options.subdomain ||
        NHOST_SERVICES.every((s) => options[`${s}Url`]?.startsWith('https://')),
      'Set production coordinates',
    );
    check(
      NHOST_SERVICES.every(
        (s) =>
          !options[`${s}Url`] || options[`${s}Url`]!.startsWith('https://'),
      ),
      'Use HTTPS',
    );
    check(options.timeoutMs, 'Set a bounded timeout');
  }
  return {
    name: options.name ?? 'default',
    jwt: !!options.jwt,
    tenants: Object.keys(options.tenants?.projects ?? {}),
  };
}
/** Inspect decorated policies, registered projects and handlers. Only expose to trusted operators. */
export function inspectApplication(
  registry: NhostRegistry,
  controllers: Type[],
  events?: { names: () => string[] },
  discovery?: Pick<DiscoveryService, 'getProviders'>,
) {
  return {
    projects: registry.names(),
    providers:
      discovery
        ?.getProviders()
        .map((p) => p.metatype?.name)
        .filter(Boolean) ?? [],
    events: events?.names() ?? [],
    controllers: controllers.map((c) => ({
      name: c.name,
      methods: new MetadataScanner()
        .getAllMethodNames(c.prototype)
        .map((name) => {
          const fn = c.prototype[name];
          const meta = (key: symbol) =>
            Reflect.getMetadata(key, fn) ?? Reflect.getMetadata(key, c);
          return {
            name,
            mode: meta(AUTH_MODE),
            roles: meta(AUTH_ROLES),
            guards: [c, fn].flatMap((target) =>
              (Reflect.getMetadata(GUARDS_METADATA, target) ?? []).map(
                (g: Type) => g.name,
              ),
            ),
          };
        }),
    })),
  };
}
/** Read-only, bounded checks. No implicit function invocation. */
export async function dashboard(registry: NhostRegistry, healthPath?: string) {
  return Promise.all(
    registry.names().map(async (name) => {
      const client = registry.get(name).client;
      return {
        name,
        services: await Promise.all(
          NHOST_SERVICES.map(async (service) => {
            const start = performance.now();
            if (service === 'functions' && !healthPath)
              return { service, state: 'skipped' };
            const opts = { signal: AbortSignal.timeout(5000) };
            try {
              const response = await {
                auth: () => client.auth.healthCheckGet(opts),
                storage: () => client.storage.getVersion(opts),
                graphql: () =>
                  client.graphql.request(
                    { query: 'query Health { __typename }' },
                    opts,
                  ),
                functions: () =>
                  client.functions.fetch(healthPath!, {
                    method: 'GET',
                    ...opts,
                  }),
              }[service]();
              return {
                service,
                state:
                  response.status >= 200 && response.status < 300
                    ? 'up'
                    : 'down',
                ms: performance.now() - start,
              };
            } catch {
              return { service, state: 'down', ms: performance.now() - start };
            }
          }),
        ),
      };
    }),
  );
}
