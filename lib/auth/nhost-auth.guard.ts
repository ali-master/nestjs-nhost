import {
  Inject,
  Injectable,
  type ExecutionContext,
  type CanActivate,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';

import { NhostRegistry } from '../services/nhost-registry.service.js';
import { NhostError } from '../errors/nhost.error.js';
import { nhostRequest, setNhostContext } from '../utils/nhost-context.util.js';
import type { Policy } from './nhost-auth.decorator.js';
import {
  AUTH_RULES,
  AUTH_MODE,
  AUTH_PROJECT,
  AUTH_ROLES,
  AUTH_CLAIMS,
  AUTH_POLICY,
} from './nhost-auth.constants.js';

/** Verify the credential before evaluating any authorization metadata. */
@Injectable()
export class NhostAuthGuard implements CanActivate {
  /** Use the application-local registry and Nest metadata reader. */
  constructor(
    @Inject(NhostRegistry) private readonly registry: NhostRegistry,
    @Inject(Reflector) private readonly reflector: Reflector,
  ) {}
  /** Method settings take precedence over controller defaults per metadata key. */
  async canActivate(ctx: ExecutionContext) {
    const targets = [ctx.getHandler(), ctx.getClass()];
    const read = <T>(key: symbol): T | undefined =>
      this.reflector.getAllAndOverride<T>(key, targets);
    const access = read<string>(AUTH_MODE);
    if (access === 'public') return true;
    const connection = this.registry.get(read<string>(AUTH_PROJECT));
    const req = (connection.context ?? nhostRequest)(ctx);
    const state = await connection.request(
      ctx.getType<string>() === 'ws' ? { headers: req.headers } : req,
    );
    const { user } = state;
    const allowed = read<string[]>(AUTH_ROLES),
      expected = read<Record<string, unknown>>(AUTH_CLAIMS),
      test = read<Policy>(AUTH_POLICY);
    const rules = targets.flatMap(
      (target) => (Reflect.getMetadata(AUTH_RULES, target) ?? []) as Policy[],
    );
    if (!user) {
      if (access !== 'optional' || allowed || expected || test || rules.length)
        throw new NhostError('authentication');
    } else if (
      (allowed && !allowed.includes(user.role)) ||
      (expected &&
        Object.entries(expected).some(
          ([k, v]) => !Object.hasOwn(user.claims, k) || user.claims[k] !== v,
        )) ||
      (test && !(await test(user, ctx)))
    ) {
      throw new NhostError('authorization');
    }
    if (user)
      for (const rule of rules)
        if (!(await rule(user, ctx))) throw new NhostError('authorization');
    setNhostContext(ctx, state);
    return true;
  }
}

/** The same guard enforces authentication and roles to avoid unsafe ordering. */
export { NhostAuthGuard as NhostRolesGuard };
