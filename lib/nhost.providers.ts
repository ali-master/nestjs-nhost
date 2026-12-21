import { Scope, type Provider } from '@nestjs/common';
import { REQUEST } from '@nestjs/core';
import type { NhostClient } from '@nhost/nhost-js';

import type {
  NhostOptions,
  NhostAsyncOptions,
  NhostOptionsFactory,
} from './interfaces/nhost-module-options.interface.js';
import type { RequestLike } from './interfaces/nhost-request.interface.js';
import { NhostConnection } from './services/nhost-connection.service.js';
import { NhostRegistry } from './services/nhost-registry.service.js';
import { check } from './utils/nhost-error.util.js';
import { NHOST_SERVICES } from './nhost.constants.js';
import {
  createNhostToken,
  getNhostToken,
  getNhostAdminToken,
  getNhostConnectionToken,
  getNhostRequestToken,
} from './utils/nhost-token.util.js';

/** Bind the SDK and its clients to one named connection. */
function createClientProviders(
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
  for (const service of NHOST_SERVICES) {
    clients.push({
      provide: createNhostToken(name, service),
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

/** Keep private options providers separate from publicly exported clients. */
export function createNhostProviders(options: NhostAsyncOptions) {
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
  const registration = createClientProviders(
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
  return { setup, registration };
}
