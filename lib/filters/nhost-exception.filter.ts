import {
  Catch,
  Inject,
  type ArgumentsHost,
  type ExceptionFilter,
} from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { FetchError } from '@nhost/nhost-js/fetch';

import { NhostError } from '../errors/nhost.error.js';
import { nhostError } from '../utils/nhost-error.util.js';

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
