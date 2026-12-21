import {
  createRemoteJWKSet,
  jwtVerify,
  type JWTVerifyGetKey,
  type JWTPayload,
} from 'jose';

import type { Identity } from '../interfaces/nhost-request.interface.js';
import type { Verification } from '../interfaces/nhost-project-options.interface.js';
import { NhostError } from '../errors/nhost.error.js';
import { check, nhostError } from './nhost-error.util.js';
import { isRecord } from './is-record.util.js';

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
