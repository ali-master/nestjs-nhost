import { SetMetadata } from '@nestjs/common';

import { WEBHOOK_METADATA } from './nhost-webhook.constants.js';

/** Accept a verified arbitrary webhook. */
export const NhostWebhook = () =>
  SetMetadata(WEBHOOK_METADATA, { kind: 'custom' });

/** Match a Hasura event trigger by its configured name. */
export const NhostEvent = (name: string) =>
  SetMetadata(WEBHOOK_METADATA, { kind: 'trigger', name });

/** Match a Hasura Action by its configured name. */
export const NhostAction = (name: string) =>
  SetMetadata(WEBHOOK_METADATA, { kind: 'action', name });

/** Match a scheduled event with an optional cron name. */
export const NhostScheduledEvent = (name?: string) =>
  SetMetadata(WEBHOOK_METADATA, { kind: 'scheduled', name });
