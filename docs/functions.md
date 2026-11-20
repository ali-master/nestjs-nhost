# Functions and serverless handlers

Use `@InjectNhostFunctions()` for a trusted job or the request SDK for delegated user access. `functionsUrl` controls the service base. Start paths with a slash. The SDK concatenates them with the base. Keep paths fixed and encode query arguments. The terminal transport checks origin and path and disallows automatic redirects.

```ts
import { nhostError, type NhostRequest } from '@usex/nestjs-nhost'

export async function processDocument(ctx: NhostRequest, id: string, signal: AbortSignal) {
  const fn = ctx.client.functions
  const options = { signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]) }
  try {
    const report = await fn.post<{ received: boolean }>('/report', { id }, options)
    if (report.body.received) await fn.post('/notifications', { document: id }, options)
    return (await fn.fetch('/process?' + new URLSearchParams({ id }), {
      ...options, method: 'PUT', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ state: 'queued' }),
    })).body
  } catch (error) { throw nhostError(error, 'functions') }
}
```

Only /report is bundled locally. Provision application-specific notification and processing handlers before using those paths. Response decoding follows Content-Type. Type parameters describe expected output, so validate untrusted data separately. SDK 4.11 post uses a truthiness check on the body. For false, zero or an empty string, use fetch with explicit JSON serialization. Use an idempotency key before retrying writes.

## Hosting

[Nhost Functions](https://docs.nhost.io/products/functions) maps files under functions/ to Express-style default exports. [The example](../local/runtime/functions/report.js) runs in the official local image. Keep the entry file thin. Put reusable Nest services in a sibling library and bootstrap an application context for a job. Avoid an HTTP listener inside a handler. Choose a [supported runtime](https://docs.nhost.io/products/functions/runtimes) satisfying this package's engine. A full HTTP API can run as a container on Run.

```ts
import { Module } from '@nestjs/common'
import { NestFactory } from '@nestjs/core'
import { NhostModule, getNhostToken, type NhostClient } from '@usex/nestjs-nhost'

@Module({ imports: [NhostModule.forRoot()] })
class Jobs {}

export default async function status(_req: unknown, res: { json(value: unknown): void }) {
  const app = await NestFactory.createApplicationContext(Jobs, { logger: false })
  try {
    const sdk = app.get<NhostClient>(getNhostToken())
    res.json({ status: (await sdk.auth.healthCheckGet()).status })
  } finally { await app.close() }
}
```

Set the target project's coordinates in Jobs before deployment. Cloud execution has not been tested.

