# Reliable event processing

Use [webhook verification](events.md) at the HTTP boundary and [schema.sql](schema.sql) in a private schema. Register one singleton handler per trigger. Hasura trigger creation and retry configuration stay in your deployment.

```ts
import { Body, Controller, Injectable, Module, Post, UseGuards } from '@nestjs/common'
import {
  NhostEventsModule, NhostHandlerRegistry, OnNhostEvent, NhostEvent,
  NhostIdempotent, NhostRetry, NhostWebhookGuard, NHOST_WEBHOOK, type Delivery,
} from '@usex/nestjs-nhost/events'
import { NhostOutbox, postgresOutbox } from '@usex/nestjs-nhost/outbox'

export function orderEvents(
  query: Parameters<typeof postgresOutbox>[0],
  secret: string,
  sendReceipt: (orderId: string, idempotencyKey: string) => Promise<void>,
) {
  @Injectable()
  class Orders {
    @OnNhostEvent('order_created', value => typeof value === 'string' && value.length > 0)
    @NhostIdempotent()
    @NhostRetry({ attempts: 5, delayMs: 1000, backoff: 'exponential' })
    async created(event: Delivery) {
      await sendReceipt(String(event.payload), JSON.stringify([event.tenant, event.name, event.id]))
    }
  }

  @Controller('hooks')
  class Hooks {
    constructor(private readonly queue: NhostOutbox) {}
    @Post('orders')
    @UseGuards(NhostWebhookGuard)
    @NhostEvent('order_created')
    async receive(@Body() body: {id: string; event: {data: {new: {id: string}}}}) {
      const delivery = {
        id: body.id, tenant: 'shop', name: 'order_created',
        payload: body.event?.data?.new?.id,
      }
      await this.queue.enqueue(delivery)
      return { accepted: true }
    }
  }

  @Module({
    imports: [NhostEventsModule],
    controllers: [Hooks],
    providers: [
      Orders, NhostWebhookGuard, {provide: NHOST_WEBHOOK, useValue: {secret}},
      {provide: NhostOutbox, inject: [NhostHandlerRegistry],
        useFactory: (handlers: NhostHandlerRegistry) =>
          new NhostOutbox(handlers, postgresOutbox(query), metric => console.info(metric))},
    ],
    exports: [NhostOutbox],
  })
  class OrdersModule {}
  return OrdersModule
}
```

The controller accepts Hasura deliveries after durable insertion. Reject malformed envelopes before calling the controller and use a project-specific secret. Apply body-size limits. Choose the tenant from trusted routing. Only enqueue the necessary payload. Do not retain tokens or entire authentication events.

## Atomic writes and workers

```ts
import { NhostOutbox, postgresOutbox } from '@usex/nestjs-nhost/outbox'
import type { Delivery } from '@usex/nestjs-nhost/events'

export async function commitOrder(queue: NhostOutbox, event: Delivery,
  tx: Parameters<typeof postgresOutbox>[0], writeOrder: () => Promise<void>) {
  await writeOrder()
  return queue.enqueue(event, postgresOutbox(tx))
}

export async function tick(queue: NhostOutbox) {
  const job = await queue.processOne(60000)
  if (job && job.status === 'dead') console.error('Review dead delivery', job.id)
  return job
}
```

- Start the transaction in the application. Bind both callbacks to the same checked-out connection. Commit after both succeed. Roll back on any failure. A webhook after a remote write cannot include that remote write in this transaction.
- Invoke `tick` from your worker or scheduler. Poll with idle backoff. Stop polling on shutdown and drain active work. A result of `false` means no job was ready. Handler failures are returned in `error`. Handle these privately. Database errors and lost leases reject.
- Claims use PostgreSQL row locks and SKIP LOCKED. Workers need synchronized clocks. Bound each downstream operation to less than the lease. A crash or slow operation can cause redelivery. A unique database row prevents duplicate admission. External side effects must accept the same idempotency key on retry.
- Inspect `nhost_outbox` rows with status `dead`. Resolve the cause and call `await queue.replay(id)` from an authorized operator command. Only dead rows can be replayed. Keep completed IDs through the upstream retry window. Purge old rows by an application retention job.
- The application can dispatch into its existing job queue or domain event bus in the handler. Await durable acceptance before returning. Registration does not install a queue runtime or scheduler.
