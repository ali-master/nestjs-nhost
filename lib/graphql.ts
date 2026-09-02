import { createClient, type ClientOptions } from 'graphql-ws';
import { FetchError } from '@nhost/nhost-js/fetch';
import type { GraphQLResponse } from '@nhost/nhost-js/graphql';
import { isRecord } from './session.js';
import { nhostError } from './errors.js';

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
/** Own a lazy graphql-transport-ws connection per identity with fresh credentials on reconnect. */
export class NhostSubscriptions {
  readonly client;
  /** Provide a trusted endpoint and a token supplier for this identity only. */
  constructor(
    url: string,
    accessToken: () => Promise<string>,
    webSocketImpl?: ClientOptions['webSocketImpl'],
  ) {
    this.client = createClient({
      url,
      webSocketImpl,
      lazy: true,
      connectionParams: async () => ({
        headers: { Authorization: 'Bearer ' + (await accessToken()) },
      }),
    });
  }
  /** Reconnect active subscriptions after a token rotation. */
  renew() {
    this.client.terminate();
  }
  /** Dispose sockets and retries when Nest closes the provider. */
  async onModuleDestroy() {
    await this.client.dispose();
  }
}
