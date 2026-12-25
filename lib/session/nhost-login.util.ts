import { randomBytes } from 'node:crypto';
import { generatePKCEPair } from '@nhost/nhost-js/auth';
import type { NhostClient } from '@nhost/nhost-js';
import { NhostError } from '../errors/nhost.error.js';
import type { SessionStore } from './session-store.interface.js';
/** Bind to a unique server-side browser session and project. Pass the challenge to the provider sign-in flow. */
export async function beginOAuth(store: SessionStore, binding: string) {
  const state = randomBytes(32).toString('base64url');
  const { verifier, challenge } = await generatePKCEPair();
  if (
    !binding ||
    !(await store.swap(
      JSON.stringify(['oauth', binding, state]),
      null,
      verifier,
      300000,
    ))
  )
    throw new NhostError('session');
  return { state, codeChallenge: challenge };
}
/** Exchange a single-use callback on a fresh isolated SDK client. */
export async function completeOAuth(
  client: NhostClient,
  store: SessionStore,
  binding: string,
  state: string,
  code: string,
) {
  const key = JSON.stringify(['oauth', binding, state]);
  const codeVerifier = await store.get(key);
  if (!code || !codeVerifier || !(await store.swap(key, codeVerifier, null, 0)))
    throw new NhostError('authentication');
  return (await client.auth.tokenExchange({ code, codeVerifier })).body.session;
}
/** Exchange an Nhost personal access token on an isolated SDK client. */
export async function exchangeApiKey(
  client: NhostClient,
  personalAccessToken: string,
) {
  if (!personalAccessToken) throw new NhostError('authentication');
  return (await client.auth.signInPAT({ personalAccessToken })).body.session;
}
