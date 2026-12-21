import type { ExecutionContext } from '@nestjs/common';

import type {
  NhostRequest,
  RequestLike,
} from '../interfaces/nhost-request.interface.js';
import { NhostError } from '../errors/nhost.error.js';

const scope = Symbol('scope');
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
export function getNhostContext(ctx: ExecutionContext) {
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

/** Bind verified state to one handler, even when resolvers share an envelope. */
export function setNhostContext(ctx: ExecutionContext, state: NhostRequest) {
  const states = (invocation(ctx)[scope] ??= new Map());
  states.set(ctx.getHandler(), state);
}
