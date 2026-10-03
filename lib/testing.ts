import { randomBytes } from 'node:crypto';
import { SignJWT } from 'jose';
import type { User } from '@nhost/nhost-js/auth';
import type { StoredSession } from '@nhost/nhost-js';
import type { FetchFunction } from '@nhost/nhost-js/fetch';
import { createNhostClient } from '@nhost/nhost-js';
import { MemoryStorage } from '@nhost/nhost-js/session';
import { NhostModule, getNhostToken } from './module.js';
import type { Verification } from './options.js';

/** Fixture with a real SDK and a queue of isolated HTTP responses. Never uses the network. */
export class NhostMockClient {
  readonly calls: Parameters<FetchFunction>[] = [];
  #responses: Response[] = [];
  readonly key = randomBytes(32);
  readonly jwt: Verification = { algorithms: ['HS256'], key: this.key };
  /** Capture outgoing SDK options and return the next expected response. */
  readonly fetch: FetchFunction = async (url, init) => {
    this.calls.push([url, init]);
    const response = this.#responses.shift();
    if (!response) throw Error('Missing mock response');
    return response;
  };
  readonly client = createNhostClient({
    storage: new MemoryStorage(),
    configure: [
      (clients) => {
        for (const service of [
          clients.auth,
          clients.storage,
          clients.functions,
          clients.graphql,
        ])
          service.pushChainFunction(() => this.fetch);
      },
    ],
  });
  /** Queue a GraphQL envelope, upload result, function body or raw response. */
  reply(body: unknown, status = 200) {
    this.#responses.push(
      body instanceof Response ? body : Response.json(body, { status }),
    );
    return this;
  }
  /** Issue an isolated test session with an absolute expiration in Unix seconds. */
  async session(
    id: string,
    exp = Math.floor(Date.now() / 1000) + 900,
    roles = ['user'],
    claims: Record<string, unknown> = {},
  ): Promise<StoredSession> {
    const user: User = {
      id,
      displayName: id,
      avatarUrl: '',
      createdAt: new Date(0).toISOString(),
      defaultRole: roles[0] ?? 'user',
      roles,
      isAnonymous: false,
      emailVerified: true,
      locale: 'en',
      metadata: null,
      phoneNumberVerified: false,
    };
    const payload = {
      jti: crypto.randomUUID(),
      ...claims,
      sub: id,
      exp,
      'https://hasura.io/jwt/claims': {
        'x-hasura-user-id': id,
        'x-hasura-allowed-roles': roles,
        'x-hasura-default-role': user.defaultRole,
      },
    };
    const accessToken = await new SignJWT(payload)
      .setProtectedHeader({ alg: 'HS256' })
      .sign(this.key);
    return {
      user,
      accessToken,
      decodedToken: { ...payload, exp: exp * 1000 },
      refreshToken: crypto.randomUUID(),
      refreshTokenId: crypto.randomUUID(),
      accessTokenExpiresIn: exp - Math.floor(Date.now() / 1000),
    };
  }
  /** Create a guard-ready request using the session credential. */
  request(session: StoredSession) {
    return { headers: { authorization: 'Bearer ' + session.accessToken } };
  }
  /** Override the service client in a Nest test. */
  provider(name?: string) {
    return { provide: getNhostToken(name), useValue: this.client };
  }
}
/** Install a named mock including request and guard providers. */
export class NhostTestingModule {
  /** Include in TestingModule imports without Jest or Vitest as runtime dependencies. */
  static forRoot(mock = new NhostMockClient(), name?: string) {
    return NhostModule.forRoot({
      name,
      client: mock.client,
      fetch: mock.fetch,
      jwt: mock.jwt,
    });
  }
}
