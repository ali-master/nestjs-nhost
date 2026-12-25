# Streaming, resilience and diagnostics

## Large files

The SDK's [buffered upload](storage.md) is useful for small validated files. The streaming API sends a single multipart file to the configured Storage REST endpoint using Node fetch. It forwards the verified bearer and active role from a request, rejects redirects and uses HTTPS outside loopback. Supply a trusted transport explicitly for instrumentation. SDK middleware and privileged headers are not inherited.

```ts
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { Writable } from 'node:stream'
import type { ReadableStream as NodeStream } from 'node:stream/web'
import type { NhostRequest } from '@usex/nestjs-nhost'
import { uploadStream, downloadStream, withQuota, purgeFiles } from '@usex/nestjs-nhost/storage'

export function upload(ctx: NhostRequest, source: Readable,
  reserve: () => Promise<{commit: (result: Awaited<ReturnType<typeof uploadStream>>) => Promise<void>;release: () => Promise<void>}>) {
  return withQuota(reserve, () => uploadStream(ctx, source, {
    name: 'scan.pdf', bucket: 'quarantine', maxBytes: 32 * 1024 * 1024,
    type: 'application/pdf', signal: AbortSignal.timeout(30000),
    progress: bytes => console.info('Bytes read', bytes),
  }))
}
export async function download(ctx: NhostRequest, id: string, sink: Writable) {
  const response = await downloadStream(ctx, id)
  await pipeline(Readable.fromWeb(response.body as NodeStream<Uint8Array>), sink)
}
export function expire(ctx: NhostRequest, ids: AsyncIterable<string>) {
  return purgeFiles(ctx, ids, AbortSignal.timeout(20000))
}
```

Use binary input and a safe ASCII filename. Set explicit request deadlines. Progress measures bytes read from the source. Keep a quarantine bucket private until the application approves content. Atomically reserve the maximum allowed bytes per tenant, commit the actual stored size on success and reconcile ambiguous results after connection failures. A failed quota commit needs reconciliation, because the remote object can already exist. Yield only expired objects that have been claimed for removal and verified to have no live references. The cleanup helper deletes each yielded ID.

```ts
import { NhostFilePipe } from '@usex/nestjs-nhost/storage'
export function avatar(validateSignatureAndScan: (file: File) => Promise<boolean>, resize: (file: File) => Promise<File>) {
  return new NhostFilePipe({
    maxBytes: 2000000, types:['image/png'], extensions:['png'],
    inspect:validateSignatureAndScan, transform:resize,
  })
}
```

Convert small files with `uploadFile` before passing them to `pipe.transform(file)`. Checks run before and after the application transformer. Supply content detection, anti-malware and image processing in the host app. Client-provided filenames and MIME headers alone do not prove file safety.

## Bound upstream work

```ts
import { NhostModule, type NhostRequest } from '@usex/nestjs-nhost'
import { NhostResilience } from '@usex/nestjs-nhost/resilience'
import { audited, actorKey, type AuditEntry } from '@usex/nestjs-nhost/operations'

const policy = new NhostResilience({
  attempts: 3, timeoutMs: 3500, baseDelayMs: 100, concurrency: 32,
  failureThreshold: 5, resetMs: 15000,
})
export const project = NhostModule.forRoot({
  subdomain:'example',region:'eu-central-1',
  fetch: policy.wrap(), dispose: () => policy.onModuleDestroy(),
})
export function report(ctx: NhostRequest, write: (entry: AuditEntry) => Promise<void>) {
  return audited(ctx,'reports.read',async () => ({key: actorKey(ctx)}),write)
}
```

Use an instance per failure domain. The connection shares one budget across its services in this example. The bound covers fetch through response headers. Cancel or drain bodies promptly. Only bodyless GET and HEAD requests are eligible for jittered retries after transport TypeErrors or selected transient HTTP failures. POST, mutations and streams are never replayed. A full bulkhead rejects immediately. While the circuit is open new calls fail fast. After cooldown one probe is allowed. Supply a fetch implementation that honors AbortSignal. Use Nest lifecycle ownership or the explicit disposal hook.

The audit sink receives a fixed operation label, tenant, actor, role, outcome and latency. It runs on success and failure. Sink failures propagate, so use an appropriate durable sink and idempotent writes. Control access to audit records and their retention. For application limits use `actorKey` with a separate trusted discriminator for anonymous callers. The host owns throttling, caching, Passport strategies, Swagger, scheduling, job queues, CQRS, inbound WebSockets and async context propagation.

## CLI and diagnostics

```bash
npx nestjs-nhost init
npx nestjs-nhost validate
npx nestjs-nhost inspect
npx nestjs-nhost graph
npx nestjs-nhost doctor
npx nestjs-nhost dashboard
npx nestjs-nhost generate guard
npx nestjs-nhost generate policy
npx nestjs-nhost generate webhook
npx nestjs-nhost generate action
```

Edit `nhost.tools.json` before network checks. Configuration files are operator input. Never point them at untrusted URLs or include credentials. SDK defaults target local services when no coordinates are set.

```json
{
  "production": true,
  "projects": [
    {"name":"catalog","subdomain":"example","region":"eu-central-1","timeoutMs":4000}
  ]
}
```

`validate` checks configuration. `inspect` lists configured connections. `graph` prints project-to-service edges. `doctor` checks SDK version, read-only service probes and basic JWKS shape when a public JWKS URL is provided under `jwt.key` with approved algorithms. It cannot certify token trust. For Functions supply an explicitly safe GET `healthPath`. It exits with failure when a required check is down. `dashboard` writes a private HTML snapshot without overwriting existing files. Use `dashboard nhost.tools.json status.html` to change its location. For schema tools see [GraphQL tools](graphql-tools.md).

```ts
import type { Type } from '@nestjs/common'
import type { DiscoveryService } from '@nestjs/core'
import type { NhostRegistry } from '@usex/nestjs-nhost'
import type { NhostHandlerRegistry } from '@usex/nestjs-nhost/events'
import { dashboard, inspectApplication, renderDashboard } from '@usex/nestjs-nhost/operations'
export async function developerReport(registry: NhostRegistry, events: NhostHandlerRegistry, discovery: DiscoveryService) {
  const controllers = discovery.getControllers().map(c => c.metatype).filter((c): c is Type => !!c?.prototype)
  const inventory = inspectApplication(registry, controllers, events, discovery)
  return renderDashboard(await dashboard(registry), inventory)
}
```

Treat this report as internal. Only supply controllers with class constructors. The tool lists registered providers and guard metadata. Global guards may also apply.
