import {
  Catch,
  Inject,
  HttpException,
  type ArgumentsHost,
  type ExceptionFilter,
} from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { FetchError } from '@nhost/nhost-js/fetch';
import { errors } from 'jose';

const statuses = {
  configuration: 500,
  connection: 500,
  tenant: 404,
  authentication: 401,
  expired: 401,
  session: 401,
  authorization: 403,
  graphql: 502,
  storage: 502,
  functions: 502,
  auth: 502,
  network: 503,
  timeout: 504,
  cancelled: 408,
  upload: 413,
  webhook: 401,
};
/** Stable error identifiers safe for API consumers. */
export type NhostErrorCode = keyof typeof statuses;
/** A sanitized exception with no upstream body, request or credentials. */
export class NhostError extends HttpException {
  /** Preserve useful upstream client status codes without copying exception messages. */
  constructor(
    readonly code: NhostErrorCode,
    readonly upstreamStatus?: number,
    hint?: string,
  ) {
    const status =
      upstreamStatus && upstreamStatus >= 400 && upstreamStatus < 500
        ? upstreamStatus
        : statuses[code];
    super(
      { statusCode: status, code, message: hint ?? 'Nhost ' + code + ' error' },
      status,
    );
  }
}
/** Convert known SDK, transport and verification failures to public errors. */
export function nhostError(
  error: unknown,
  service: NhostErrorCode = 'network',
): NhostError {
  if (error instanceof NhostError) return error;
  if (error instanceof FetchError) return new NhostError(service, error.status);
  if (error instanceof errors.JWTExpired) return new NhostError('expired');
  if (error instanceof Error && error.name === 'TimeoutError')
    return new NhostError('timeout');
  if (error instanceof Error && error.name === 'AbortError')
    return new NhostError('cancelled');
  return new NhostError(service);
}
/** Fail at configuration time with a static, actionable hint. */
export function check(condition: unknown, hint: string): asserts condition {
  if (!condition) throw new NhostError('configuration', undefined, hint);
}
/** Map uncaught SDK errors on HTTP routes using the active Nest adapter. */
@Catch(FetchError, NhostError)
export class NhostExceptionFilter implements ExceptionFilter {
  /** Inject the HTTP adapter for either supported HTTP platform. */
  constructor(
    @Inject(HttpAdapterHost) private readonly host: HttpAdapterHost,
  ) {}
  /** Send only the sanitized status and public body. */
  catch(error: unknown, context: ArgumentsHost) {
    const e = nhostError(error);
    if (context.getType<string>() !== 'http') return e;
    this.host.httpAdapter.reply(
      context.switchToHttp().getResponse(),
      e.getResponse(),
      e.getStatus(),
    );
  }
}
