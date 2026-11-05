import { parseCookie, stringifySetCookie, type SetCookie } from 'cookie';
import {
  createRemoteJWKSet,
  jwtVerify,
  type JWTVerifyGetKey,
  type JWTPayload,
} from 'jose';
import type {
  Identity,
  ProjectOptions,
  RequestLike,
  Verification,
} from './options.js';
import { check, nhostError, NhostError } from './errors.js';

/** Read a single header and reject ambiguous multi-value credentials. */
export function header(request: RequestLike, name: string) {
  const value = request.headers[name.toLowerCase()];
  if (Array.isArray(value)) throw new NhostError('authentication');
  return value;
}
/** Read exactly one credential source, failing closed for malformed Bearer headers. */
export function credential(request: RequestLike, options: ProjectOptions) {
  if (options.extractToken) return options.extractToken(request);
  const raw = header(request, options.header ?? 'authorization');
  if (raw !== undefined) {
    const token = /^Bearer ([^\s,]+)$/i.exec(raw)?.[1];
    if (!token) throw new NhostError('authentication');
    return token;
  }
  if (options.cookie)
    return parseCookie(header(request, 'cookie') ?? '')[options.cookie];
}
/** Serialize an HttpOnly access-token cookie. Pass null to expire it. */
export function sessionCookie(
  name: string,
  token: string | null,
  options: Pick<SetCookie, 'secure' | 'sameSite' | 'path' | 'maxAge'> = {},
) {
  return stringifySetCookie({
    name,
    value: token ?? '',
    path: '/',
    secure: true,
    sameSite: 'strict',
    ...options,
    httpOnly: true,
    ...(token === null ? { maxAge: 0 } : {}),
  });
}
/** Build a project-local verification function with a reusable remote key cache. */
export function verifier(options: Verification) {
  const {
    key,
    namespace = 'https://hasura.io/jwt/claims',
    ...settings
  } = options;
  check(
    settings.algorithms?.length &&
      settings.algorithms.every((a) =>
        /^(?:HS|RS|ES|PS)(?:256|384|512)$|^EdDSA$/.test(a),
      ),
    'Specify allowed JWT signing algorithms',
  );
  if (key instanceof URL)
    check(
      key.protocol === 'https:' &&
        !settings.algorithms.some((a) => a.startsWith('HS')),
      'Use HTTPS and asymmetric algorithms for remote JWKS',
    );
  if (key instanceof Uint8Array)
    check(
      key.length >= 32 && settings.algorithms.every((a) => a.startsWith('HS')),
      'Use at least 32 bytes and only HMAC algorithms with a symmetric key',
    );
  const source = key instanceof URL ? createRemoteJWKSet(key) : key;
  const rules = { ...settings, requiredClaims: ['sub', 'exp'] };
  const resolve: JWTVerifyGetKey =
    typeof source === 'function' ? source : async () => source;
  return async (token: string, requested?: string): Promise<Identity> => {
    let claims: JWTPayload;
    try {
      const result = await jwtVerify(token, resolve, rules);
      claims = result.payload;
    } catch (e) {
      throw nhostError(e, 'authentication');
    }
    const hasura = claims[namespace];
    if (
      !claims.sub ||
      !isRecord(hasura) ||
      hasura['x-hasura-user-id'] !== claims.sub
    )
      throw new NhostError('session');
    const roles = hasura['x-hasura-allowed-roles'];
    const role = requested ?? hasura['x-hasura-default-role'];
    if (
      !Array.isArray(roles) ||
      !roles.every((r) => typeof r === 'string') ||
      typeof role !== 'string' ||
      !role ||
      !roles.includes(role)
    )
      throw new NhostError('authorization');
    return { id: claims.sub, claims, hasura, role, roles };
  };
}
/** Narrow structured untrusted values before accessing fields. */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
