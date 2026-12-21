import { it, expect, vi } from 'vitest';
import { randomBytes } from 'node:crypto';
import { Injectable, Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ContextIdFactory } from '@nestjs/core';
import { createNhostClient, type NhostClient } from '@nhost/nhost-js';
import { MemoryStorage } from '@nhost/nhost-js/session';
import {
  NhostModule,
  NhostRegistry,
  NhostConnection,
  InjectNhost,
  InjectNhostStorage,
  InjectNhostFunctions,
  InjectNhostGraphQL,
  InjectNhostAuth,
  InjectNhostAdmin,
  InjectNhostConnection,
  InjectNhostRequest,
  getNhostToken,
  type NhostRequest,
  type NhostOptions,
} from '../lib/index.js';
import { NhostMockClient, NhostTestingModule } from '../lib/testing/index.js';

it('resolves named services, feature imports, request storage and shutdown', async () => {
  const dispose = vi.fn();
  const root = NhostModule.forRoot({
    name: 'one',
    global: true,
    dispose,
    admin: { adminSecret: randomBytes(32).toString('hex') },
  });
  @Injectable()
  class Consumer {
    constructor(
      @InjectNhost('one') readonly client: NhostClient,
      @InjectNhostStorage('one') readonly files: NhostClient['storage'],
      @InjectNhostFunctions('one') readonly fn: NhostClient['functions'],
      @InjectNhostAuth('one') readonly auth: NhostClient['auth'],
      @InjectNhostGraphQL('one') readonly graph: NhostClient['graphql'],
      @InjectNhostAdmin('one') readonly admin: NhostClient,
      @InjectNhostConnection('one') readonly conn: NhostConnection,
      @InjectNhostRequest('one') readonly ctx: NhostRequest,
    ) {}
  }
  const app = await Test.createTestingModule({
    imports: [NhostModule.forFeature(root)],
    providers: [Consumer],
  }).compile();
  const id = ContextIdFactory.create();
  app.registerRequestByContextId({ headers: {} }, id);
  const consumer = await app.resolve(Consumer, id);
  const { client, files, graph, auth, fn, admin, conn, ctx } = consumer;
  expect([files, graph, auth, fn]).toEqual([
    client.storage,
    client.graphql,
    client.auth,
    client.functions,
  ]);
  expect(conn.admin()).toBe(admin);
  expect(new Set([client, admin, ctx.client]).size).toBe(3);
  const registry = app.get(NhostRegistry);
  expect(registry.names()).toEqual(['one']);
  expect(() => registry.get()).toThrow();
  expect(() => registry.add(conn)).toThrow();
  await app.close();
  expect(dispose).toHaveBeenCalledOnce();
  expect(registry.names()).toEqual([]);
});

it('handles factory, class, existing, clientFactory and mock overrides', async () => {
  const mock = new NhostMockClient();
  class Options {
    createNhostOptions() {
      return { client: mock.client };
    }
  }
  @Module({ providers: [Options], exports: [Options] })
  class Settings {}
  const app = await Test.createTestingModule({
    imports: [
      NhostModule.forRootAsync({ name: 'a', useClass: Options }),
      NhostModule.forRootAsync({
        name: 'b',
        useExisting: Options,
        imports: [Settings],
      }),
      NhostModule.forRootAsync({
        name: 'c',
        imports: [Settings],
        inject: [Options],
        useFactory: (o: Options) => ({
          clientFactory: async () => o.createNhostOptions().client,
        }),
      }),
      NhostTestingModule.forRoot(mock),
      NhostTestingModule.forRoot(undefined, 'd'),
    ],
  }).compile();
  for (const name of ['a', 'b', 'c', 'default'])
    expect(app.get(getNhostToken(name))).toBe(mock.client);
  expect(mock.provider()).toEqual({
    provide: getNhostToken(),
    useValue: mock.client,
  });
  mock
    .reply({ data: { ok: true } })
    .reply({ received: true })
    .reply({ processedFiles: [] }, 201);
  expect(
    (await mock.client.graphql.request({ query: '{ ok }' })).body.data,
  ).toEqual({ ok: true });
  expect((await mock.client.functions.post('/report', { a: 1 })).body).toEqual({
    received: true,
  });
  expect(
    (
      await mock.client.storage.uploadFiles({
        'file[]': [new File(['a'], 'a')],
      })
    ).status,
  ).toBe(201);
  await expect(mock.client.functions.fetch('/unexpected')).rejects.toThrow();
  await app.close();
});

it('rejects unsafe configuration and missing privileges', async () => {
  expect(() => NhostModule.forRootAsync({})).toThrow();
  expect(() => NhostModule.forRoot({ name: 'x:y' })).toThrow();
  const bad: NhostOptions[] = [
    { region: 'eu' },
    { authUrl: 'file:///tmp/x' },
    { graphqlUrl: '' },
    { timeoutMs: -1 },
    { admin: { adminSecret: '' } },
    { client: createNhostClient(), clientFactory: createNhostClient },
    { tenants: { resolve: () => '', projects: {}, capacity: -1 } },
    {
      tenants: {
        resolve: () => '',
        projects: { bad: { storage: new MemoryStorage() } },
      },
    },
  ];
  for (const o of bad)
    await expect(NhostConnection.connect('bad', o)).rejects.toMatchObject({
      code: 'configuration',
    });
  const project = await NhostConnection.connect('a', {});
  expect(() => project.admin()).toThrow();
  await expect(
    project.request({ headers: { authorization: 'Bearer invalid' } }),
  ).rejects.toMatchObject({ code: 'configuration' });
  const invalid = Test.createTestingModule({
    imports: [
      NhostModule.forRootAsync({ useFactory: () => ({ name: 'wrong' }) }),
    ],
  });
  await expect(invalid.compile()).rejects.toThrow();
});

it('isolates concurrent tenants, request sessions, claims, roles, and outbound headers', async () => {
  const a = new NhostMockClient(),
    b = new NhostMockClient();
  const options = (m: NhostMockClient, name: string) => ({
    jwt: m.jwt,
    graphqlUrl: 'https://' + name + '.example.org/query',
    fetch: async (url: string, init?: RequestInit) => {
      await new Promise((resolve) => setImmediate(resolve));
      const h = new Headers(init?.headers);
      return Response.json({
        data: {
          url,
          token: h.get('authorization'),
          role: h.get('x-hasura-role'),
          secret: h.get('x-hasura-admin-secret'),
        },
      });
    },
  });
  const conn = await NhostConnection.connect('main', {
    tenants: {
      capacity: 1,
      projects: { a: options(a, 'a'), b: options(b, 'b') },
      resolve: (req) => String(req.headers.tenant),
    },
  });
  const clients = await Promise.all(
    Array.from({ length: 64 }, async (_, i) => {
      const owner = String(i),
        tenant = i % 2 ? 'a' : 'b',
        mock = i % 2 ? a : b;
      const session = await mock.session(owner, undefined, ['user', 'editor'], {
        owner,
      });
      const role = i % 3 ? 'user' : 'editor';
      const req = {
        headers: {
          ...mock.request(session).headers,
          tenant,
          'x-hasura-role': role,
        },
      };
      const state = await conn.request(req);
      expect(await conn.request(req)).toBe(state);
      expect(state.user?.claims.owner).toBe(owner);
      expect(state.user?.id).toBe(owner);
      expect(state.tenant).toBe(tenant);
      expect(state.session).toBeNull();
      state.client.sessionStorage.set(session);
      await new Promise((resolve) => setImmediate(resolve));
      expect(state.session?.user?.id).toBe(owner);
      const { body } = await state.client.graphql.request({
        query: '{ test }',
      });
      expect(body.data).toEqual({
        url: 'https://' + tenant + '.example.org/query',
        role,
        token: 'Bearer ' + session.accessToken,
        secret: null,
      });
      return state.client;
    }),
  );
  expect(new Set(clients).size).toBe(64);
  await expect(
    conn.request({
      headers: { ...a.request(await a.session('a')).headers, tenant: 'b' },
    }),
  ).rejects.toMatchObject({ code: 'authentication' });
  expect(() => conn.request({ headers: { tenant: '__proto__' } })).toThrow();
  const empty = await NhostConnection.connect('x', {
    tenants: { resolve: () => '', projects: {} },
  });
  expect(() => empty.request({ headers: {} })).toThrow();
});

it('evicts cached privileged clients, isolates secrets and respects zero capacity', async () => {
  const mock = new NhostMockClient(),
    adminSecret = randomBytes(32).toString('hex');
  const project = {
    fetch: mock.fetch,
    admin: {
      adminSecret,
      role: 'user',
      sessionVariables: { 'user-id': 'test' },
    },
  };
  for (const capacity of [0, 1, 2]) {
    const c = await NhostConnection.connect('root', {
      ...project,
      tenants: {
        resolve: () => 'a',
        projects: { a: project, b: project },
        capacity,
      },
    });
    const first = c.admin('a');
    c.admin('b');
    expect(c.admin('a') === first).toBe(capacity === 2);
    mock.reply({ data: {} }).reply({ data: {} }).reply({ data: {} });
    for (const client of [
      first,
      c.client,
      (await c.request({ headers: {} })).client,
    ])
      await client.graphql.request({ query: '{ __typename }' });
    const [admin, ...others] = mock.calls
      .splice(0)
      .map((call) => new Headers(call[1]?.headers));
    expect(admin!.get('x-hasura-admin-secret') === adminSecret).toBe(true);
    expect(admin!.get('x-hasura-user-id')).toBe('test');
    for (const headers of others)
      expect(headers.has('x-hasura-admin-secret')).toBe(false);
    await expect(
      c.client.functions.fetch('/x', {
        headers: { 'x-hasura-admin-secret': 'bad' },
      }),
    ).rejects.toThrow();
  }
});

it('coalesces explicit rotation and never writes an old session into another request', async () => {
  const mock = new NhostMockClient();
  const before = await mock.session('me'),
    after = await mock.session('me');
  const storage = new MemoryStorage();
  storage.set(before);
  const c = await NhostConnection.connect('a', {
    jwt: mock.jwt,
    fetch: mock.fetch,
    requestStorage: () => storage,
  });
  const ctx = await c.request({ headers: {} });
  expect(ctx.session?.user?.id).toBe('me');
  expect(mock.calls).toHaveLength(0);
  mock.reply(after);
  const rotated = await Promise.all([
    c.rotate(before.refreshToken),
    c.rotate(before.refreshToken),
  ]);
  expect(rotated[0]?.refreshToken).toBe(after.refreshToken);
  expect(rotated[0]).not.toBe(rotated[1]);
  expect(mock.calls).toHaveLength(1);
  expect(ctx.session?.refreshToken).toBe(before.refreshToken);
  await expect(c.request(mock.request(after))).rejects.toMatchObject({
    code: 'session',
  });
  mock.reply({ error: 'expired' }, 401);
  await expect(c.rotate(before.refreshToken)).rejects.toMatchObject({
    code: 'session',
  });
  await expect(c.rotate('')).rejects.toThrow();
});

it('rejects origin and service path changes before sending credentials', async () => {
  const fetch = vi.fn();
  const c = await NhostConnection.connect('safe', {
    fetch,
    functionsUrl: 'https://fn.example',
    admin: { adminSecret: randomBytes(32).toString('hex') },
  });
  await expect(
    c.admin().functions.fetch('@different.example/api'),
  ).rejects.toMatchObject({ code: 'authorization' });
  const m = new NhostMockClient();
  const nested = await NhostConnection.connect('prefix', {
    fetch,
    functionsUrl: 'https://fn.example/v1',
    jwt: m.jwt,
  });
  await expect(nested.client.functions.fetch('/../escape')).rejects.toThrow();
  const user = await nested.request(m.request(await m.session('a')));
  await expect(
    user.client.functions.fetch('/safe', {
      headers: { authorization: 'Bearer changed' },
    }),
  ).rejects.toThrow();
  const anonymous = await nested.request({ headers: {} });
  await expect(
    anonymous.client.functions.fetch('/safe', {
      headers: { 'x-hasura-role': 'staff' },
    }),
  ).rejects.toThrow();
  expect(fetch).not.toHaveBeenCalled();
});
