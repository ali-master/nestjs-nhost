import type {
  NhostClient as OfficialClient,
  NhostClientOptions,
} from '@nhost/nhost-js';
import type {
  NhostClient,
  NhostRequest,
  NhostOptions,
  ProjectOptions,
  getNhostStorageToken,
  getNhostAuthToken,
} from '../lib/index.js';

type Assert<T extends true> = T;
type Equal<A, B> = [A, B] extends [B, A] ? true : false;
type Typed<T> = 0 extends 1 & T ? false : true;

/** Compile-time checks that declarations retain the actual SDK and differentiated Nest keys. */
export type Contracts = [
  Assert<Typed<NhostClient>>,
  Assert<Typed<NhostClient['graphql']['request']>>,
  Assert<Equal<NhostClient, OfficialClient>>,
  Assert<Equal<NhostRequest['client'], OfficialClient>>,
  Assert<NhostClientOptions extends ProjectOptions ? true : false>,
  Assert<NhostClientOptions extends NhostOptions ? true : false>,
  Assert<
    ReturnType<typeof getNhostAuthToken> extends ReturnType<
      typeof getNhostStorageToken
    >
      ? false
      : true
  >,
  Assert<
    Equal<NhostRequest['session'], ReturnType<OfficialClient['getUserSession']>>
  >,
];
