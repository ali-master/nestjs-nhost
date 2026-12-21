import { timingSafeEqual } from 'node:crypto';
import {
  Inject,
  Injectable,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';

import { nhostRequest } from '../utils/nhost-context.util.js';
import { header } from '../utils/nhost-session.util.js';
import { isRecord } from '../utils/is-record.util.js';
import { NhostError } from '../errors/nhost.error.js';
import { check } from '../utils/nhost-error.util.js';
import type { WebhookOptions } from './nhost-webhook-options.interface.js';
import { NHOST_WEBHOOK, WEBHOOK_METADATA } from './nhost-webhook.constants.js';

/** Authenticate inbound webhooks and bind the route to the expected trigger. */
@Injectable()
export class NhostWebhookGuard implements CanActivate {
  /** Resolve secrets through DI without placing them in route metadata. */
  constructor(
    @Inject(NHOST_WEBHOOK) private readonly options: WebhookOptions,
    @Inject(Reflector) private readonly reflector: Reflector,
  ) {
    check(options.secret?.trim(), 'Configure a webhook secret');
  }
  /** Reject unsigned or mismatched deliveries before application processing. */
  async canActivate(ctx: ExecutionContext) {
    const req = nhostRequest(ctx);
    const secret = Buffer.from(this.options.secret);
    const got = Buffer.from(
      header(req, this.options.header ?? 'x-webhook-secret') ?? '',
    );
    if (secret.length !== got.length || !timingSafeEqual(secret, got))
      throw new NhostError('webhook');
    if (
      this.options.verify &&
      (!('rawBody' in req) ||
        !Buffer.isBuffer(req.rawBody) ||
        !(await this.options.verify(req.rawBody, req.headers)))
    )
      throw new NhostError('webhook');
    const match = this.reflector.getAllAndOverride<{
      kind: string;
      name?: string;
    }>(WEBHOOK_METADATA, [ctx.getHandler(), ctx.getClass()]);
    const body = 'body' in req && isRecord(req.body) ? req.body : {};
    if (!match) throw new NhostError('authorization');
    const item = match.kind === 'scheduled' ? body : body[match.kind];
    if (match.name && (!isRecord(item) || item.name !== match.name))
      throw new NhostError('authorization');
    if (match.kind === 'scheduled' && typeof body.scheduled_time !== 'string')
      throw new NhostError('authorization');
    return true;
  }
}
