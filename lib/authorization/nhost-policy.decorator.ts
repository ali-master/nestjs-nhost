import { type ExecutionContext } from '@nestjs/common';
import type { Identity } from '../interfaces/nhost-request.interface.js';
import type { Policy } from '../auth/nhost-auth.decorator.js';
import { AUTH_RULES } from '../auth/nhost-auth.constants.js';
import { check } from '../utils/nhost-error.util.js';
export function allOf(...rules: Policy[]): Policy {
  check(rules.length, 'At least one rule required');
  return async (u, c) => {
    for (const r of rules) if (!(await r(u, c))) return false;
    return true;
  };
}
export function anyOf(...rules: Policy[]): Policy {
  check(rules.length, 'At least one rule required');
  return async (u, c) => {
    for (const r of rules) if (await r(u, c)) return true;
    return false;
  };
}
/** These rules accumulate across class and method decorators. */
export function requirePolicy(rule: Policy): ClassDecorator & MethodDecorator {
  return (
    target: object,
    _key?: string | symbol,
    descriptor?: PropertyDescriptor,
  ) => {
    const owner = descriptor?.value ?? target;
    const rules: Policy[] = Reflect.getMetadata(AUTH_RULES, owner) ?? [];
    Reflect.defineMetadata(AUTH_RULES, [...rules, rule], owner);
  };
}
/** Configure the trusted claim name and the exact MFA marker for your issuer. */
export function NhostRequireMfa(claim = 'amr', marker = 'mfa') {
  return requirePolicy((user) => {
    const value = user.claims[claim];
    return (
      Object.hasOwn(user.claims, claim) &&
      (Array.isArray(value) ? value.includes(marker) : value === marker)
    );
  });
}
/** Pass an application ability factory, or implement the same can interface. */
export function NhostCan<T>(
  action: string,
  subject: T,
  ability: (
    identity: Identity,
    ctx: ExecutionContext,
  ) => { can: (action: string, subject: T) => boolean },
) {
  return requirePolicy((u, c) => ability(u, c).can(action, subject));
}
export function NhostOwnsResource(
  resolve: (
    ctx: ExecutionContext,
    user: Identity,
  ) => Promise<string | undefined>,
) {
  return requirePolicy(async (u, c) => (await resolve(c, u)) === u.id);
}
/** Read signed attributes only. Hasura remains authoritative for database rows. */
export function inspectPermissions(user: Identity) {
  return {
    subject: user.id,
    role: user.role,
    roles: [...user.roles],
    attributes: Object.keys(user.hasura),
  };
}
