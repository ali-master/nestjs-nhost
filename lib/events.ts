import { timingSafeEqual } from 'node:crypto';
import {
  Inject,
  Injectable,
  SetMetadata,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { nhostRequest } from './auth.js';
import { header, isRecord } from './session.js';
import { NhostError, check } from './errors.js';
const event = Symbol('webhook');
/** Accept a verified arbitrary webhook. */
export const NhostWebhook = () => SetMetadata(event, { kind: 'custom' });
/** Match a Hasura event trigger by its configured name. */
export const NhostEvent = (name: string) =>
  SetMetadata(event, { kind: 'trigger', name });
/** Match a Hasura Action by its configured name. */
export const NhostAction = (name: string) =>
  SetMetadata(event, { kind: 'action', name });
/** Match a scheduled event with an optional cron name. */
export const NhostScheduledEvent = (name?: string) =>
  SetMetadata(event, { kind: 'scheduled', name });
/** Supply a shared header via a Nest value or factory provider. */
export const NHOST_WEBHOOK = Symbol('Nhost webhook options');
/** Secrets must come from trusted application configuration. */
export interface WebhookOptions {
  /** Hasura header value configured using value_from_env. */
  secret: string;
  /** Incoming secret header, default x-webhook-secret. */
  header?: string;
  /** Optional additional verification for providers with a real raw-body signature scheme. */
  verify?: (
    raw: Buffer,
    headers: Record<string, string | string[] | undefined>,
  ) => boolean | Promise<boolean>;
}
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
    }>(event, [ctx.getHandler(), ctx.getClass()]);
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
