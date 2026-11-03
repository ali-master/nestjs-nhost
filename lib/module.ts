import {
  Inject,
  Injectable,
  Module,
  Scope,
  type DynamicModule,
  type Provider,
} from '@nestjs/common';
import { REQUEST } from '@nestjs/core';
import type { NhostClient } from '@nhost/nhost-js';
import { NhostConnection } from './connection.js';
import { check, NhostError } from './errors.js';
import type {
  NhostOptions,
  NhostAsyncOptions,
  NhostOptionsFactory,
  RequestLike,
} from './options.js';

/** Validate project names before forming stable Nest injection keys. */
function token<K extends string>(name: string, kind: K) {
  check(
    /^[A-Za-z0-9._-]+$/.test(name),
    'Use a nonempty alphanumeric connection name with dots, underscores or hyphens',
  );
  return `nhost:${name}:${kind}` as const;
}
/** Resolve the service provider token for a named project. */
export const getNhostToken = (name = 'default') => token(name, 'client');
/** Inject the trusted service provider for a registered project. */
export const InjectNhost = (name?: string) => Inject(getNhostToken(name));
/** Resolve the Auth provider token for a named project. */
export const getNhostAuthToken = (name = 'default') => token(name, 'auth');
/** Inject the Auth provider for a registered project. */
export const InjectNhostAuth = (name?: string) =>
  Inject(getNhostAuthToken(name));
/** Resolve the GraphQL provider token for a named project. */
export const getNhostGraphQLToken = (name = 'default') =>
  token(name, 'graphql');
/** Inject the GraphQL provider for a registered project. */
export const InjectNhostGraphQL = (name?: string) =>
  Inject(getNhostGraphQLToken(name));
/** Resolve the Functions provider token for a named project. */
export const getNhostFunctionsToken = (name = 'default') =>
  token(name, 'functions');
/** Inject the Functions provider for a registered project. */
export const InjectNhostFunctions = (name?: string) =>
  Inject(getNhostFunctionsToken(name));
/** Resolve the Storage provider token for a named project. */
export const getNhostStorageToken = (name = 'default') =>
  token(name, 'storage');
/** Inject the Storage provider for a registered project. */
export const InjectNhostStorage = (name?: string) =>
  Inject(getNhostStorageToken(name));
/** Resolve the Admin provider token for a named project. */
export const getNhostAdminToken = (name = 'default') => token(name, 'admin');
/** Inject the Admin provider for a registered project. */
export const InjectNhostAdmin = (name?: string) =>
  Inject(getNhostAdminToken(name));
/** Resolve the Connection provider token for a named project. */
export const getNhostConnectionToken = (name = 'default') =>
  token(name, 'connection');
/** Inject the Connection provider for a registered project. */
export const InjectNhostConnection = (name?: string) =>
  Inject(getNhostConnectionToken(name));
/** Resolve the Request provider token for a named project. */
export const getNhostRequestToken = (name = 'default') =>
  token(name, 'request');
/** Inject the Request provider for a registered project. */
export const InjectNhostRequest = (name?: string) =>
  Inject(getNhostRequestToken(name));

/** Application-local registry shared by root and feature imports. */
@Injectable()
export class NhostRegistry {
  #projects = new Map<string, NhostConnection>();
  /** Prevent ambiguous provider resolution. */
  add(connection: NhostConnection) {
    check(
      !this.#projects.has(connection.name),
      'Each Nhost root must have a unique name',
    );
    this.#projects.set(connection.name, connection);
  }
  /** Fail closed on missing connections, including misspelled tenant names. */
  get(name = 'default') {
    const project = this.#projects.get(name);
    if (!project) throw new NhostError('connection');
    return project;
  }
  /** List names only. */
  names() {
    return [...this.#projects.keys()];
  }
  /** Release registry references on shutdown. */
  onModuleDestroy() {
    this.#projects.clear();
  }
}

/** Share only the registry across module imports. */
@Module({ providers: [NhostRegistry], exports: [NhostRegistry] })
class RegistryModule {}

/** Build providers for either a root or a feature registration. */
function providers(
  name: string,
  connection: Provider,
  admin: boolean,
): Provider[] {
  const inject = [getNhostConnectionToken(name)];
  const clients: Provider[] = [
    connection,
    {
      provide: getNhostToken(name),
      inject,
      useFactory: (c: NhostConnection) => c.client,
    },
    {
      provide: getNhostRequestToken(name),
      scope: Scope.REQUEST,
      inject: [...inject, REQUEST],
      useFactory: (
        c: NhostConnection,
        req: RequestLike & { req?: RequestLike; request?: RequestLike },
      ) => c.request(req.req ?? req.request ?? req),
    },
  ];
  for (const service of ['auth', 'storage', 'graphql', 'functions'] as const) {
    clients.push({
      provide: token(name, service),
      inject: [getNhostToken(name)],
      useFactory: (client: NhostClient) => client[service],
    });
  }
  if (admin)
    clients.push({
      provide: getNhostAdminToken(name),
      inject,
      useFactory: (c: NhostConnection) => c.admin(),
    });
  return clients;
}

/** Nest dynamic module for independent Nhost projects. */
@Module({})
export class NhostModule {
  /** Register one synchronous project. */
  static forRoot(options: NhostOptions = {}): DynamicModule {
    return this.forRootAsync({
      name: options.name,
      global: options.global,
      useFactory: () => options,
      admin: !!options.admin,
    });
  }
  /** Register exactly one factory, class or existing Nest provider. */
  static forRootAsync(options: NhostAsyncOptions): DynamicModule {
    const {
      name = 'default',
      useFactory,
      useClass,
      useExisting,
      inject = [],
      admin = false,
    } = options;
    check(
      [useFactory, useClass, useExisting].filter(Boolean).length === 1,
      'Specify exactly one options provider',
    );
    const config = Symbol('Nhost options');
    const source = useClass ?? useExisting;
    const setup: Provider[] = useFactory
      ? [{ provide: config, useFactory, inject }]
      : [
          ...(useClass ? [useClass] : []),
          {
            provide: config,
            inject: [source!],
            useFactory: (factory: NhostOptionsFactory) =>
              factory.createNhostOptions(),
          },
        ];
    const registration = providers(
      name,
      {
        provide: getNhostConnectionToken(name),
        inject: [NhostRegistry, config],
        useFactory: async (registry: NhostRegistry, resolved: NhostOptions) => {
          check(
            resolved && (!resolved.name || resolved.name === name),
            'Declare the connection name on forRootAsync',
          );
          const connection = await NhostConnection.connect(name, resolved);
          registry.add(connection);
          return connection;
        },
      },
      admin,
    );
    return {
      module: NhostModule,
      global: options.global,
      imports: [RegistryModule, ...(options.imports ?? [])],
      providers: [...setup, ...registration],
      exports: [RegistryModule, ...registration],
    };
  }
  /** Re-export a root into a feature module. Pass its module import for non-global providers. */
  static forFeature(root: DynamicModule): DynamicModule {
    check(
      root.module === NhostModule,
      'Pass the same Nhost root module instance to forFeature',
    );
    return { module: NhostModule, imports: [root], exports: [NhostModule] };
  }
}
