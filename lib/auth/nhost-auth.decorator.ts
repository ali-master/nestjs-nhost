import { SetMetadata, type ExecutionContext } from '@nestjs/common';

import type { Identity } from '../interfaces/nhost-request.interface.js';
import {
  AUTH_MODE,
  AUTH_PROJECT,
  AUTH_ROLES,
  AUTH_CLAIMS,
  AUTH_POLICY,
} from './nhost-auth.constants.js';

/** Require a verified access token. This is the guard default. */
export const NhostAuthenticated = () => SetMetadata(AUTH_MODE, 'required');

/** Skip all authentication and policy checks for this handler. */
export const NhostPublic = () => SetMetadata(AUTH_MODE, 'public');

/** Allow a missing credential but reject malformed or invalid credentials. */
export const NhostOptionalAuth = () => SetMetadata(AUTH_MODE, 'optional');

/** Select a registered project for this guard, including its tenant resolver. */
export const NhostProject = (name: string) => SetMetadata(AUTH_PROJECT, name);

/** Require one of the selected active roles. */
export const NhostRoles = (...allowed: string[]) =>
  SetMetadata(AUTH_ROLES, allowed);

/** Require exact matches on signed, top-level scalar JWT fields. */
export const NhostRequireClaims = (
  expected: Record<string, string | number | boolean>,
) => SetMetadata(AUTH_CLAIMS, expected);

/** Additional resource-specific authorization using verified identity. */
export type Policy = (
  user: Identity,
  context: ExecutionContext,
) => boolean | Promise<boolean>;

/** Apply a synchronous or asynchronous authorization callback. */
export const NhostPolicy = (test: Policy) => SetMetadata(AUTH_POLICY, test);
