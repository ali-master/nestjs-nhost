import { it, expect, vi } from 'vitest';
import { SignJWT, generateKeyPair, exportJWK, createLocalJWKSet } from 'jose';
import { Test } from '@nestjs/testing';
import { APP_GUARD } from '@nestjs/core';
import { ExecutionContextHost } from '@nestjs/core/helpers/execution-context-host.js';
import {
  Controller,
  Get,
  Post,
  UseGuards,
  type ExecutionContext,
} from '@nestjs/common';
import {
  NhostConnection,
  NhostExceptionFilter,
  NhostModule,
} from '../lib/index.js';
import {
  NhostAuthGuard,
  NhostAuthenticated,
  NhostPublic,
  NhostOptionalAuth,
  NhostRole,
  NhostRoles,
  NhostTenant,
  NhostRequireClaims,
  NhostPolicy,
  NhostProject,
  NhostUser,
  NhostUserId,
  NhostSession,
  NhostClaims,
  NhostAccessToken,
  NhostContext,
  verifier,
  sessionCookie,
  nhostRequest,
} from '../lib/auth/index.js';
import {
  NhostWebhookGuard,
  NHOST_WEBHOOK,
  NhostAction,
  NhostWebhook,
  NhostScheduledEvent,
  NhostEvent,
} from '../lib/events/index.js';
import { NhostMockClient } from '../lib/testing/index.js';
import { randomBytes } from 'node:crypto';

it('rejects invalid signatures, missing claims, wrong issuer and audience and expired sessions', async () => {
  const mock = new NhostMockClient();
  const verify = verifier({ ...mock.jwt, issuer: 'trusted', audience: 'api' });
  const signed = async (changes: Record<string, unknown>) =>
    new SignJWT({
      iss: 'trusted',
      aud: 'api',
      exp: 2100000000,
      sub: 'one',
      'https://hasura.io/jwt/claims': {
        'x-hasura-user-id': 'one',
        'x-hasura-default-role': 'user',
        'x-hasura-allowed-roles': ['user'],
      },
      ...changes,
    })
      .setProtectedHeader({ alg: 'HS256' })
      .sign(mock.key);
  for (const change of [
    { exp: undefined },
    { sub: undefined },
    { iss: 'other' },
    { aud: 'other' },
    { nbf: 4100000000 },
    { sub: 'two' },
    { 'https://hasura.io/jwt/claims': null },
  ])
    await expect(verify(await signed(change))).rejects.toThrow();
  await expect(verify(await signed({ exp: 3 }))).rejects.toMatchObject({
    code: 'expired',
  });
  await expect(verify(await signed({}), 'admin')).rejects.toMatchObject({
    code: 'authorization',
  });
  await expect(
    verifier(new NhostMockClient().jwt)(await signed({})),
  ).rejects.toThrow();
  expect((await verify(await signed({}))).id).toBe('one');
  expect(() => verifier({ ...mock.jwt, algorithms: ['none'] })).toThrow();
  expect(() =>
    verifier({ ...mock.jwt, key: new URL('http://bad.example') }),
  ).toThrow();
  expect(() => verifier({ ...mock.jwt, key: new Uint8Array(2) })).toThrow();
  expect(
    verifier({
      key: new URL('https://keys.example.org'),
      algorithms: ['RS256'],
    }),
  ).toBeTypeOf('function');
});
it('uses JOSE key selection for overlapping signing keys and rejects unknown kid', async () => {
  const pairs = await Promise.all([
    generateKeyPair('ES256'),
    generateKeyPair('ES256'),
  ]);
  const keys = await Promise.all(
    pairs.map(async (p, i) => ({
      ...(await exportJWK(p.publicKey)),
      kid: String(i),
    })),
  );
  const verify = verifier({
    key: createLocalJWKSet({ keys }),
    algorithms: ['ES256'],
    typ: 'nhost-session+jwt',
  });
  for (const [i, pair] of pairs.entries()) {
    const payload = (await new NhostMockClient().session('id')).decodedToken;
    const token = await new SignJWT(payload)
      .setExpirationTime('1m')
      .setProtectedHeader({
        kid: String(i),
        alg: 'ES256',
        typ: 'nhost-session+jwt',
      })
      .sign(pair.privateKey);
    expect((await verify(token)).id).toBe('id');
  }
  const unknown = await new SignJWT({})
    .setProtectedHeader({
      kid: 'unknown',
      alg: 'ES256',
      typ: 'nhost-session+jwt',
    })
    .sign(pairs[0]!.privateKey);
  await expect(verify(unknown)).rejects.toThrow();
});

it('handles custom extraction, cookies, explicit role and malformed credentials', async () => {
  const m = new NhostMockClient();
  const { accessToken } = await m.session('one');
  const cookie = sessionCookie('access', accessToken);
  expect(cookie).toContain('HttpOnly');
  expect(cookie).toContain('Secure');
  expect(cookie).toContain('SameSite=Strict');
  expect(sessionCookie('access', null)).toContain('Max-Age=0');
  const c = await NhostConnection.connect('root', {
    jwt: m.jwt,
    cookie: 'access',
    header: 'X-Token',
    fetch: m.fetch,
  });
  const ctx = await c.request({ headers: { cookie } });
  expect(ctx.user?.id).toBe('one');
  await expect(
    ctx.client.functions.fetch('/x', { headers: { 'x-hasura-role': 'admin' } }),
  ).rejects.toThrow();
  for (const headers of [
    { 'x-token': 'Basic bad', cookie },
    { 'x-token': ['x', 'y'] },
    { 'x-hasura-role': 'user' },
  ])
    await expect(c.request({ headers })).rejects.toThrow();
  const custom = await NhostConnection.connect('root', {
    jwt: m.jwt,
    extractToken: () => accessToken,
  });
  expect((await custom.request({ headers: {} })).user?.id).toBe('one');
});

it('enforces global and named policies and extracts verified request parameters', async () => {
  const mock = new NhostMockClient();
  const extract = vi.fn((ctx: ExecutionContext) => nhostRequest(ctx));
  @Controller()
  @NhostProject('api')
  @NhostAuthenticated()
  class Routes {
    @Get('public') @NhostPublic() public() {
      return true;
    }
    @Get('optional') @NhostOptionalAuth() optional(@NhostUserId() id?: string) {
      return { id };
    }
    @Get('admin') @NhostRoles('admin') admin() {
      return true;
    }
    @Get('policy') @NhostPolicy(async () => false) policy() {
      return true;
    }
    @Get('claims') @NhostRequireClaims({ verified: true }) claims() {
      return true;
    }
    @Get('safe')
    @NhostRoles('user')
    @NhostPolicy((user) => user.id === 'u')
    safe(
      @NhostUser() user: { id: string },
      @NhostRole() role: string,
      @NhostClaims() claims: { sub: string },
      @NhostTenant() tenant: string,
      @NhostAccessToken() token: string,
      @NhostSession() session: unknown,
      @NhostContext() ctx: { accessToken: string },
    ) {
      return {
        id: user.id,
        role,
        tenant,
        sub: claims.sub,
        session,
        same: token === ctx.accessToken,
      };
    }
    @Get('error') async error() {
      return mock.client.functions.fetch('/bad');
    }
  }
  const mod = await Test.createTestingModule({
    imports: [
      NhostModule.forRoot({ name: 'api', jwt: mock.jwt, context: extract }),
    ],
    controllers: [Routes],
    providers: [
      { provide: APP_GUARD, useClass: NhostAuthGuard },
      NhostExceptionFilter,
    ],
  }).compile();
  const app = mod.createNestApplication();
  app.useGlobalFilters(app.get(NhostExceptionFilter));
  await app.listen(0, '127.0.0.1');
  try {
    const url = await app.getUrl();
    const get = (route: string, headers?: Record<string, string>) =>
      fetch(url + '/' + route, { headers });
    const { headers } = mock.request(await mock.session('u'));
    expect((await get('public')).status).toBe(200);
    expect((await get('optional')).status).toBe(200);
    expect(
      (await get('optional', { authorization: 'Bearer invalid' })).status,
    ).toBe(401);
    expect((await get('safe')).status).toBe(401);
    for (const path of ['admin', 'policy', 'claims'])
      expect((await get(path, headers)).status).toBe(403);
    expect(
      (
        await get(
          'claims',
          mock.request(
            await mock.session('u', undefined, ['user'], { verified: true }),
          ).headers,
        )
      ).status,
    ).toBe(200);
    expect(await (await get('safe', headers)).json()).toEqual({
      id: 'u',
      sub: 'u',
      role: 'user',
      tenant: 'api',
      session: null,
      same: true,
    });
    mock.reply({ message: 'private detail' }, 403);
    const err = await get('error', headers);
    expect(err.status).toBe(403);
    expect(await err.text()).not.toContain('private detail');
    expect(extract).toHaveBeenCalled();
  } finally {
    await app.close();
  }
});

it('handles inbound raw body, trigger, action, schedule and custom verification', async () => {
  const secret = randomBytes(32).toString('hex');
  @Controller()
  @UseGuards(NhostWebhookGuard)
  class Hooks {
    @Post('event') @NhostEvent('saved') event() {
      return true;
    }
    @Post('action') @NhostAction('command') action() {
      return true;
    }
    @Post('cron') @NhostScheduledEvent('send') cron() {
      return true;
    }
    @Post('custom') @NhostWebhook() custom() {
      return true;
    }
    @Post('missing') missing() {
      return true;
    }
  }
  const app = (
    await Test.createTestingModule({
      controllers: [Hooks],
      providers: [
        {
          provide: NHOST_WEBHOOK,
          useValue: { secret, verify: (raw: Buffer) => !raw.includes('bad') },
        },
      ],
    }).compile()
  ).createNestApplication({ rawBody: true });
  await app.listen(0, '127.0.0.1');
  try {
    const url = await app.getUrl();
    const post = async (path: string, body: unknown, value = secret) =>
      (
        await fetch(url + '/' + path, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-webhook-secret': value,
          },
          body: JSON.stringify(body),
        })
      ).status;
    expect(await post('event', { trigger: { name: 'saved' } })).toBe(201);
    expect(await post('action', { action: { name: 'command' } })).toBe(201);
    expect(await post('cron', { name: 'send', scheduled_time: 'now' })).toBe(
      201,
    );
    expect(await post('cron', { name: 'send' })).toBe(403);
    expect(await post('custom', {})).toBe(201);
    expect(await post('event', {})).toBe(403);
    expect(await post('missing', {})).toBe(403);
    expect(await post('custom', { bad: true })).toBe(401);
    expect(await post('custom', {}, 'wrong')).toBe(401);
  } finally {
    await app.close();
  }
});

it('extracts GraphQL, RPC and socket carriers without importing an adapter', () => {
  const req = { headers: {} };
  for (const [type, args] of [
    ['graphql', [null, null, { req }]],
    ['rpc', [null, req]],
    ['ws', [{ request: req }]],
  ] as const) {
    const context = new ExecutionContextHost([...args]);
    context.setType(type);
    expect(nhostRequest(context)).toBe(req);
  }
  expect(() => nhostRequest(new ExecutionContextHost([{}]))).toThrow();
});

it('isolates resolver handlers on a shared envelope and rechecks socket messages', async () => {
  const { Reflector } = await import('@nestjs/core');
  const { NhostRegistry } = await import('../lib/index.js');
  const { ROUTE_ARGS_METADATA } = await import('@nestjs/common/constants.js');
  const mock = new NhostMockClient();
  const registry = new NhostRegistry();
  for (const name of ['default', 'other'])
    registry.add(await NhostConnection.connect(name, { jwt: mock.jwt }));
  const guard = new NhostAuthGuard(registry, new Reflector());
  class Routes {
    first(@NhostTenant() name: string) {
      return name;
    }
    @NhostProject('other') second(@NhostTenant() name: string) {
      return name;
    }
  }
  const req = mock.request(await mock.session('u'));
  const shared = { req };
  const contexts = (['first', 'second'] as const).map((method) => {
    const ctx = new ExecutionContextHost(
      [null, {}, shared],
      Routes,
      Routes.prototype[method],
    );
    ctx.setType('graphql');
    return { ctx, method };
  });
  await Promise.all(contexts.map((item) => guard.canActivate(item.ctx)));
  for (const { method, ctx } of contexts) {
    const metadata: Record<
      string,
      { factory: (data: unknown, ctx: ExecutionContext) => unknown }
    > = Reflect.getMetadata(ROUTE_ARGS_METADATA, Routes, method);
    expect(Object.values(metadata)[0]!.factory(undefined, ctx)).toBe(
      method === 'first' ? 'default' : 'other',
    );
  }
  const ws = (data: unknown) => {
    const ctx = new ExecutionContextHost(
      [{ request: req }, data],
      Routes,
      Routes.prototype.first,
    );
    ctx.setType('ws');
    return guard.canActivate(ctx);
  };
  await expect(ws({})).resolves.toBe(true);
  await expect(ws(1)).rejects.toMatchObject({ code: 'configuration' });
  req.headers.authorization = 'Bearer expired';
  await expect(ws({})).rejects.toMatchObject({ code: 'authentication' });
});
