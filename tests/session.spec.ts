import 'reflect-metadata';
import { it, expect, vi } from 'vitest';
import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { NhostConnection, NhostRegistry } from '../lib/index.js';
import { NhostMockClient } from '../lib/testing/index.js';
import { NhostAuthGuard, NhostOptionalAuth } from '../lib/auth/index.js';
import {
  allOf,
  anyOf,
  inspectPermissions,
  NhostCan,
  NhostOwnsResource,
  NhostRequireMfa,
  requirePolicy,
} from '../lib/authorization/index.js';
import {
  beginOAuth,
  completeOAuth,
  exchangeApiKey,
  NhostSessionService,
  postgresSessionStore,
  redisSessionStore,
} from '../lib/session/index.js';
import {
  inspectApplication,
  actorKey,
  audited,
} from '../lib/operations/index.js';
import { setTimeout as delay } from 'node:timers/promises';

import { memory } from './fixtures/session-store.js';
const mock = new NhostMockClient();
const ttlMs = 60000;
it('uses opaque handles in the guard and enforces stacked role, MFA and ownership policies', async () => {
  const store = memory();
  const connection = await NhostConnection.connect('default', {
    jwt: mock.jwt,
    session: { store, ttlMs, resolve: (req) => req.headers.sid as string },
  });
  const registry = new NhostRegistry();
  registry.add(connection);
  const sessions = connection.sessions();
  const sid = await sessions.create(
    await mock.session('me', undefined, ['editor'], { amr: ['mfa'] }),
  );
  const id2 = await sessions.create(await mock.session('them'));
  const user = (await connection.request({ headers: { sid } })).user!;
  const guard = new NhostAuthGuard(registry, new Reflector());
  @NhostRequireMfa()
  class Controller {
    @NhostCan('edit', 'Article', (u) => ({
      can: (a, s) => u.role === 'editor' && a === 'edit' && s === 'Article',
    }))
    @NhostOwnsResource(async () => 'me')
    @requirePolicy(
      allOf(
        () => true,
        anyOf(
          () => false,
          () => true,
        ),
      ),
    )
    @NhostOptionalAuth()
    save() {}
    @NhostRequireMfa('method', 'totp') other() {}
  }
  const ctx = (
    handle: string | undefined,
    method: 'save' | 'other' = 'save',
  ) => {
    const req = { headers: { sid: handle } };
    return {
      getClass: () => Controller,
      getHandler: () => Controller.prototype[method],
      getType: () => 'http',
      switchToHttp: () => ({ getRequest: () => req }),
    } as unknown as ExecutionContext;
  };
  await expect(guard.canActivate(ctx(sid))).resolves.toBe(true);
  await expect(guard.canActivate(ctx(id2))).rejects.toMatchObject({
    code: 'authorization',
  });
  await expect(guard.canActivate(ctx(undefined))).rejects.toMatchObject({
    code: 'authentication',
  });
  await expect(guard.canActivate(ctx(sid, 'other'))).rejects.toMatchObject({
    code: 'authorization',
  });
  expect(await allOf(() => false)(user, ctx(sid))).toBe(false);
  expect(await anyOf(() => false)(user, ctx(sid))).toBe(false);
  expect(() => allOf()).toThrow();
  expect(() => anyOf()).toThrow();
  expect(inspectPermissions(user).role).toBe('editor');
  expect(
    inspectApplication(registry, [Controller]).controllers[0]?.methods,
  ).toHaveLength(2);
  expect(
    inspectApplication(registry, [], { names: () => ['one'] }).events,
  ).toEqual(['one']);
  const state = await connection.request({ headers: { sid } });
  const write = vi.fn(async () => {});
  expect(actorKey(state)).toContain('me');
  expect(await audited(state, 'articles.update', async () => 42, write)).toBe(
    42,
  );
  await expect(
    audited(
      state,
      'read',
      async () => {
        throw Error('secret');
      },
      write,
    ),
  ).rejects.toThrow('secret');
  expect(JSON.stringify(write.mock.calls)).not.toContain('secret');
  await expect(
    connection.request({ headers: { sid, authorization: 'Bearer invalid' } }),
  ).rejects.toMatchObject({ code: 'session' });
  const devices = await collect(sessions.list('me'));
  expect(devices).toHaveLength(1);
  expect(await sessions.revokeDevice('them', devices[0]!.id)).toBe(false);
  await expect(sessions.revokeDevice('', 'bad')).rejects.toThrow();
  await sessions.revokeAll('me');
  await expect(sessions.read(sid)).rejects.toThrow();
  expect(await sessions.revoke(sid)).toBe(false);
  expect(await sessions.revoke(id2)).toBe(true);
});
it('coordinates separate workers and fences late rotations after revocation', async () => {
  const options = { ttlMs, store: memory(), refreshThreshold: 30 };
  const expired = await mock.session('a', 1);
  const valid = await mock.session('a');
  const rotate = vi.fn(async () => {
    await delay(5);
    return valid;
  });
  const a = new NhostSessionService('one', options, rotate),
    b = new NhostSessionService('one', options, rotate);
  const key = await a.create(expired);
  expect(
    (await Promise.all([a.read(key), b.read(key), a.read(key)])).map(
      (s) => s.accessToken,
    ),
  ).toEqual(Array(3).fill(valid.accessToken));
  expect(rotate).toHaveBeenCalledTimes(1);
  const revoked = await a.create(expired);
  const p = a.read(revoked);
  await delay(1);
  await b.revoke(revoked);
  await expect(p).rejects.toThrow();
  const bad = new NhostSessionService('two', options, () => mock.session('b'));
  await expect(bad.read(key)).rejects.toThrow();
  await expect(bad.read(await bad.create(expired))).rejects.toThrow();
  expect(
    () => new NhostSessionService('one', { ...options, ttlMs: 0 }, rotate),
  ).toThrow();
  await expect(a.create({ ...valid, refreshToken: '' })).rejects.toThrow();
  const c = await NhostConnection.connect('root', {});
  expect(() => c.sessions()).toThrow();
});
it('rejects expired session storage records and mismatched account ids', async () => {
  const store = memory();
  const service = new NhostSessionService('root', { ttlMs: 1, store }, () =>
    mock.session('a'),
  );
  const key = await service.create(await mock.session('a'));
  await delay(4);
  await expect(service.read(key)).rejects.toMatchObject({ code: 'expired' });
  const conn = await NhostConnection.connect('root', {
    jwt: mock.jwt,
    session: { ttlMs, store, resolve: () => handle },
  });
  const broken = await mock.session('user');
  broken.user!.id = 'other';
  const handle = await conn.sessions().create(broken);
  await expect(conn.request({ headers: {} })).rejects.toMatchObject({
    code: 'session',
  });
});
it('consumes PKCE state once for its browser and exchanges PATs through the SDK', async () => {
  const store = memory(),
    sdk = new NhostMockClient(),
    session = await sdk.session('user');
  const { state, codeChallenge } = await beginOAuth(store, 'a');
  expect(codeChallenge.length).toBe(43);
  await expect(beginOAuth(store, '')).rejects.toThrow();
  await expect(
    completeOAuth(sdk.client, store, 'b', state, 'code'),
  ).rejects.toThrow();
  sdk.reply({ session }).reply({ session });
  expect(
    await completeOAuth(sdk.client, store, 'a', state, 'code'),
  ).toMatchObject({ accessToken: session.accessToken });
  await expect(
    completeOAuth(sdk.client, store, 'a', state, 'code'),
  ).rejects.toThrow();
  await expect(exchangeApiKey(sdk.client, '')).rejects.toThrow();
  expect(await exchangeApiKey(sdk.client, 'personal-token')).toMatchObject({
    refreshToken: session.refreshToken,
  });
});
it('uses parameterized SQL with expiration and single-key Redis CAS', async () => {
  const query = vi.fn(async (_sql: string, _args: unknown[]) => ({
    rows: [{ id: 'a', payload: 'v' }],
  }));
  const sql = postgresSessionStore(query);
  expect(await sql.get('a')).toBe('v');
  expect(await collect(sql.keys('a'))).toEqual(['a']);
  for (const [expected, value] of [
    [null, 'v'],
    ['v', 'next'],
    ['next', null],
  ] as const)
    expect(await sql.swap('a', expected, value, 100)).toBe(true);
  expect(query.mock.calls.map(([s]) => s.split(' ')[0])).toEqual([
    'SELECT',
    'SELECT',
    'INSERT',
    'UPDATE',
    'DELETE',
  ]);
  const remote = redisSessionStore({
    get: async () => null,
    scan: async function* (p) {
      yield p;
    },
    eval: async (_script, keys, args) => {
      expect(keys).toEqual(['x']);
      expect(args[2]).toBe('123');
      return 1;
    },
  });
  expect(await remote.get('x')).toBeNull();
  expect(await collect(remote.keys('x'))).toEqual(['x']);
  expect(await remote.swap('x', null, 'v', 123)).toBe(true);
  expect(await remote.swap('x', 'v', null, 123)).toBe(true);
});

async function collect<T>(stream: AsyncIterable<T>) {
  const result: T[] = [];
  for await (const item of stream) result.push(item);
  return result;
}
it('rejects malformed handles and damaged stored tokens', async () => {
  const store = memory();
  const manager = new NhostSessionService('one', { store, ttlMs }, () =>
    mock.session('user'),
  );
  await expect(manager.read('bad')).rejects.toMatchObject({ code: 'session' });
  const session = await mock.session('user');
  const key = await manager.create({ ...session, accessToken: 'bad' });
  await expect(manager.read(key)).rejects.toMatchObject({ code: 'session' });
});
