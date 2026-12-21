import { createParamDecorator, type ExecutionContext } from '@nestjs/common';

import { getNhostContext } from '../utils/nhost-context.util.js';

/** Read user from the authenticated guard context. */
export const NhostUser = createParamDecorator(
  (_: unknown, ctx: ExecutionContext) => getNhostContext(ctx)?.user,
);

/** Read session from the authenticated guard context. */
export const NhostSession = createParamDecorator(
  (_: unknown, ctx: ExecutionContext) => getNhostContext(ctx)?.session,
);

/** Read access token from the authenticated guard context. */
export const NhostAccessToken = createParamDecorator(
  (_: unknown, ctx: ExecutionContext) => getNhostContext(ctx)?.accessToken,
);

/** Read claims from the authenticated guard context. */
export const NhostClaims = createParamDecorator(
  (_: unknown, ctx: ExecutionContext) => getNhostContext(ctx)?.user?.claims,
);

/** Read role from the authenticated guard context. */
export const NhostRole = createParamDecorator(
  (_: unknown, ctx: ExecutionContext) => getNhostContext(ctx)?.user?.role,
);

/** Read user ID from the authenticated guard context. */
export const NhostUserId = createParamDecorator(
  (_: unknown, ctx: ExecutionContext) => getNhostContext(ctx)?.user?.id,
);

/** Read tenant from the authenticated guard context. */
export const NhostTenant = createParamDecorator(
  (_: unknown, ctx: ExecutionContext) => getNhostContext(ctx)?.tenant,
);

/** Read context from the authenticated guard context. */
export const NhostContext = createParamDecorator(
  (_: unknown, ctx: ExecutionContext) => getNhostContext(ctx),
);
