import { Inject } from '@nestjs/common';

import {
  getNhostToken,
  getNhostAuthToken,
  getNhostGraphQLToken,
  getNhostFunctionsToken,
  getNhostStorageToken,
  getNhostAdminToken,
  getNhostConnectionToken,
  getNhostRequestToken,
} from '../utils/nhost-token.util.js';

/** Inject the trusted service provider for a registered project. */
export const InjectNhost = (name?: string) => Inject(getNhostToken(name));

/** Inject the Auth provider for a registered project. */
export const InjectNhostAuth = (name?: string) =>
  Inject(getNhostAuthToken(name));

/** Inject the GraphQL provider for a registered project. */
export const InjectNhostGraphQL = (name?: string) =>
  Inject(getNhostGraphQLToken(name));

/** Inject the Functions provider for a registered project. */
export const InjectNhostFunctions = (name?: string) =>
  Inject(getNhostFunctionsToken(name));

/** Inject the Storage provider for a registered project. */
export const InjectNhostStorage = (name?: string) =>
  Inject(getNhostStorageToken(name));

/** Inject the Admin provider for a registered project. */
export const InjectNhostAdmin = (name?: string) =>
  Inject(getNhostAdminToken(name));

/** Inject the Connection provider for a registered project. */
export const InjectNhostConnection = (name?: string) =>
  Inject(getNhostConnectionToken(name));

/** Inject the Request provider for a registered project. */
export const InjectNhostRequest = (name?: string) =>
  Inject(getNhostRequestToken(name));
