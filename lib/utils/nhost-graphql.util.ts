import { FetchError } from '@nhost/nhost-js/fetch';
import type { GraphQLResponse } from '@nhost/nhost-js/graphql';

import { isRecord } from './is-record.util.js';
import { nhostError } from './nhost-error.util.js';

/** Recover partial data only after validating the upstream response at runtime. */
export function partialData<T>(
  error: unknown,
  valid: (value: unknown) => value is T,
): GraphQLResponse<T> {
  if (
    error instanceof FetchError &&
    isRecord(error.body) &&
    valid(error.body.data) &&
    Array.isArray(error.body.errors)
  ) {
    return {
      data: error.body.data,
      errors: error.body.errors.map(() => ({
        message: 'GraphQL field failed',
      })),
    };
  }
  throw nhostError(error, 'graphql');
}

/** Format a safe resolver failure without returning upstream extensions or stack traces. */
export function formatNhostError(error: unknown) {
  const e = nhostError(error, 'graphql');
  return {
    message: 'Nhost request failed',
    extensions: { code: e.code, status: e.getStatus() },
  };
}
