---
name: nestjs-nhost-functions
description: "Invoke authenticated Nhost Functions from NestJS with typed results and cancellation. Use when working on functions with @usex/nestjs-nhost and the 4.x JavaScript SDK."
license: MIT
---

# NestJS Nhost Functions

Check the configured functionsUrl, handler path, request shape and response content type. Use post for JSON objects or fetch with explicit method and body. Pass a caller signal and a deadline.

```ts
import type { NhostRequest } from '@usex/nestjs-nhost'
export async function notify(ctx: NhostRequest, documentId: string, signal: AbortSignal) {
  const result = await ctx.client.functions.post<{ received: boolean }>(
    '/notify', { documentId }, { signal: AbortSignal.any([signal, AbortSignal.timeout(3000)]) })
  return result.body.received
}
```

## Security and pitfalls

Keep function paths application-controlled. Untrusted URLs can change where credentials go. Avoid logging bodies. Confirm idempotency before retrying.

## Verify

Check JSON encoding and Authorization with a mock transport. Test cancellation, timeout, non-JSON responses and a 4xx.
