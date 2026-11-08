import {
  Inject,
  Injectable,
  SetMetadata,
  createParamDecorator,
  type ExecutionContext,
  type CanActivate,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { NhostRegistry } from './module.js';
import { NhostError } from './errors.js';
import type { Identity, NhostRequest, RequestLike } from './options.js';
export { sessionCookie, verifier } from './session.js';
const mode = Symbol('authentication'),
  project = Symbol('project'),
  roles = Symbol('roles'),
  claims = Symbol('claims'),
  policy = Symbol('policy'),
  scope = Symbol('scope');
/** Require a verified access token. This is the guard default. */
export const NhostAuthenticated = () => SetMetadata(mode, 'required');
/** Skip all authentication and policy checks for this handler. */
export const NhostPublic = () => SetMetadata(mode, 'public');
/** Allow a missing credential but reject malformed or invalid credentials. */
export const NhostOptionalAuth = () => SetMetadata(mode, 'optional');
/** Select a registered project for this guard, including its tenant resolver. */
export const NhostProject = (name: string) => SetMetadata(project, name);
/** Require one of the selected active roles. */
export const NhostRoles = (...allowed: string[]) => SetMetadata(roles, allowed);
/** Require exact matches on signed, top-level scalar JWT fields. */
export const NhostRequireClaims = (
  expected: Record<string, string | number | boolean>,
) => SetMetadata(claims, expected);
/** Additional resource-specific authorization using verified identity. */
export type Policy = (
  user: Identity,
  context: ExecutionContext,
) => boolean | Promise<boolean>;
/** Apply a synchronous or asynchronous authorization callback. */
export const NhostPolicy = (test: Policy) => SetMetadata(policy, test);

type Carrier = {
  req?: RequestLike;
  request?: RequestLike;
  [scope]?: Map<ReturnType<ExecutionContext['getHandler']>, NhostRequest>;
};
/** Locate the shared transport envelope used by both guards and parameter decorators. */
function carrier(ctx: ExecutionContext): Carrier {
  switch (ctx.getType<string>()) {
    case 'graphql':
      return ctx.getArgByIndex<Carrier>(2);
    case 'ws':
      return ctx.switchToWs().getClient<Carrier>();
    case 'rpc':
      return ctx.switchToRpc().getContext<Carrier>();
    default:
      return ctx.switchToHttp().getRequest<Carrier>();
  }
}
/** Keep concurrent resolver and message identities on independent invocation objects. */
function invocation(ctx: ExecutionContext): Carrier {
  if (ctx.getType<string>() === 'ws') {
    const data: unknown = ctx.switchToWs().getData();
    if (!data || typeof data !== 'object')
      throw new NhostError(
        'configuration',
        undefined,
        'Supply a message object for socket identity',
      );
    return data;
  }
  return carrier(ctx);
}
/** Read only the state authorized for this handler. */
function current(ctx: ExecutionContext) {
  return invocation(ctx)[scope]?.get(ctx.getHandler());
}
/** Extract HTTP, Fastify or resolver requests. Other transports supply an extractor. */
export function nhostRequest(ctx: ExecutionContext): RequestLike {
  const target = carrier(ctx);
  const req = target?.req ?? target?.request ?? target;
  if (req && 'headers' in req && req.headers) return req;
  throw new NhostError(
    'configuration',
    undefined,
    'Provide a context extractor for this transport',
  );
}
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
    const access = read<string>(mode);
    if (access === 'public') return true;
    const connection = this.registry.get(read<string>(project));
    const req = (connection.context ?? nhostRequest)(ctx);
    const state = await connection.request(
      ctx.getType<string>() === 'ws' ? { headers: req.headers } : req,
    );
    const { user } = state;
    const allowed = read<string[]>(roles),
      expected = read<Record<string, unknown>>(claims),
      test = read<Policy>(policy);
    if (!user) {
      if (access !== 'optional' || allowed || expected || test)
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
    const states = (invocation(ctx)[scope] ??= new Map());
    states.set(ctx.getHandler(), state);
    return true;
  }
}
/** The same guard enforces authentication and roles to avoid unsafe ordering. */
export { NhostAuthGuard as NhostRolesGuard };
/** Read user from the authenticated guard context. */
export const NhostUser = createParamDecorator(
  (_: unknown, ctx: ExecutionContext) => current(ctx)?.user,
);
/** Read session from the authenticated guard context. */
export const NhostSession = createParamDecorator(
  (_: unknown, ctx: ExecutionContext) => current(ctx)?.session,
);
/** Read accesstoken from the authenticated guard context. */
export const NhostAccessToken = createParamDecorator(
  (_: unknown, ctx: ExecutionContext) => current(ctx)?.accessToken,
);
/** Read claims from the authenticated guard context. */
export const NhostClaims = createParamDecorator(
  (_: unknown, ctx: ExecutionContext) => current(ctx)?.user?.claims,
);
/** Read role from the authenticated guard context. */
export const NhostRole = createParamDecorator(
  (_: unknown, ctx: ExecutionContext) => current(ctx)?.user?.role,
);
/** Read userid from the authenticated guard context. */
export const NhostUserId = createParamDecorator(
  (_: unknown, ctx: ExecutionContext) => current(ctx)?.user?.id,
);
/** Read tenant from the authenticated guard context. */
export const NhostTenant = createParamDecorator(
  (_: unknown, ctx: ExecutionContext) => current(ctx)?.tenant,
);
/** Read context from the authenticated guard context. */
export const NhostContext = createParamDecorator(
  (_: unknown, ctx: ExecutionContext) => current(ctx),
);
