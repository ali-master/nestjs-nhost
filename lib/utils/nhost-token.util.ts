import { check } from './nhost-error.util.js';

/** Validate project names before forming stable Nest injection keys. */
export function createNhostToken<K extends string>(name: string, kind: K) {
  check(
    /^[A-Za-z0-9._-]+$/.test(name),
    'Use a nonempty alphanumeric connection name with dots, underscores or hyphens',
  );
  return `nhost:${name}:${kind}` as const;
}

/** Resolve the service provider token for a named project. */
export const getNhostToken = (name = 'default') =>
  createNhostToken(name, 'client');

/** Resolve the Auth provider token for a named project. */
export const getNhostAuthToken = (name = 'default') =>
  createNhostToken(name, 'auth');

/** Resolve the GraphQL provider token for a named project. */
export const getNhostGraphQLToken = (name = 'default') =>
  createNhostToken(name, 'graphql');

/** Resolve the Functions provider token for a named project. */
export const getNhostFunctionsToken = (name = 'default') =>
  createNhostToken(name, 'functions');

/** Resolve the Storage provider token for a named project. */
export const getNhostStorageToken = (name = 'default') =>
  createNhostToken(name, 'storage');

/** Resolve the Admin provider token for a named project. */
export const getNhostAdminToken = (name = 'default') =>
  createNhostToken(name, 'admin');

/** Resolve the Connection provider token for a named project. */
export const getNhostConnectionToken = (name = 'default') =>
  createNhostToken(name, 'connection');

/** Resolve the Request provider token for a named project. */
export const getNhostRequestToken = (name = 'default') =>
  createNhostToken(name, 'request');
