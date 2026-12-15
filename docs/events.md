# Events and webhooks

A Nest decorator checks incoming delivery shape. Provision triggers and Actions separately in Hasura. Configure a custom secret header using value_from_env. Hasura delivery is at least once and can arrive out of order. See [Event Triggers](https://hasura.io/docs/2.0/event-triggers/create-trigger/) and [Action handlers](https://hasura.io/docs/2.0/actions/action-handlers/).

```yaml
event_triggers:
  - name: document_created
    definition:
      enable_manual: false
      insert:
        columns: "*"
    retry_conf:
      num_retries: 5
      interval_sec: 15
      timeout_sec: 30
    webhook_from_env: DOCUMENT_CREATED_URL
    headers:
      - name: x-webhook-secret
        value_from_env: EVENT_SECRET
```

Attach this entry to the tracked public.documents table. Configure an HTTPS URL reachable from Hasura for POST /hooks/created. Set the same header on an Action named validateTitle with a title string argument and a response object containing valid Boolean. The [sample](../sample/documents.ts) uses the delivery ID as a primary key and conflict handling to avoid duplicate receipts. For actual side effects insert a business change or an outbox item in the same transaction. Return success only after durable acceptance. Retry transient errors and retain deduplication records through the retry horizon.

```ts
import { Controller, Module, Post, UseGuards } from '@nestjs/common'
import { NHOST_WEBHOOK, NhostWebhookGuard, NhostScheduledEvent, NhostWebhook } from '@usex/nestjs-nhost/events'

@Controller('events')
@UseGuards(NhostWebhookGuard)
class Incoming {
  @Post('nightly') @NhostScheduledEvent('nightly')
  scheduled() { return { accepted: true } }
  @Post('custom') @NhostWebhook()
  custom() { return { accepted: true } }
}

@Module({
  controllers: [Incoming],
  providers: [NhostWebhookGuard, { provide: NHOST_WEBHOOK, useFactory: () => ({
    secret: process.env.EVENT_SECRET, header: 'x-webhook-secret',
  }) }],
})
export class Inbound {}
```

Use `@NhostScheduledEvent()` for one-off deliveries with scheduled_time and no cron name. For auth or storage row events, track only the necessary columns and avoid credential payloads. Validate storage upload completion before work. Authentication webhooks making access decisions have their own provider-specific request and response contract. Verify the provider then return only validated session variables. Do not treat arbitrary requests as Hasura deliveries.

For providers specifying signed raw bytes enable Nest rawBody and pass `verify(raw, headers)` with the official verification library, replay checks and timestamp tolerance. This optional hook supplements the shared header. Hasura does not supply a universal webhook signature. Use an independent guard for providers unable to send the shared header.

