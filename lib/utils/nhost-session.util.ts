import { parseCookie, stringifySetCookie, type SetCookie } from 'cookie';

import type { RequestLike } from '../interfaces/nhost-request.interface.js';
import type { ProjectOptions } from '../interfaces/nhost-project-options.interface.js';
import { NhostError } from '../errors/nhost.error.js';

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
