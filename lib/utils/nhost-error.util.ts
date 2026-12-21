import { FetchError } from '@nhost/nhost-js/fetch';
import { errors } from 'jose';

import { NhostError, type NhostErrorCode } from '../errors/nhost.error.js';

/** Convert known SDK, transport and verification failures to public errors. */
export function nhostError(
  error: unknown,
  service: NhostErrorCode = 'network',
): NhostError {
  if (error instanceof NhostError) return error;
  if (error instanceof FetchError) return new NhostError(service, error.status);
  if (error instanceof errors.JWTExpired) return new NhostError('expired');
  if (error instanceof Error && error.name === 'TimeoutError')
    return new NhostError('timeout');
  if (error instanceof Error && error.name === 'AbortError')
    return new NhostError('cancelled');
  return new NhostError(service);
}

/** Fail at configuration time with a static, actionable hint. */
export function check(condition: unknown, hint: string): asserts condition {
  if (!condition) throw new NhostError('configuration', undefined, hint);
}
