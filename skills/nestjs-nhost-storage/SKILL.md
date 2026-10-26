---
name: nestjs-nhost-storage
description: "Handle Nhost files, bounded multipart streams and private downloads in NestJS. Use when working on storage with @usex/nestjs-nhost and the 4.x JavaScript SDK."
license: MIT
---

# NestJS Nhost Storage

Check storage.files permissions and bucket IDs. Set limits in Multer or Fastify multipart before reading any bytes. Supply a validated filename and type and enforce cumulative limits on batches.

```ts
import type { Readable } from 'node:stream'
import type { NhostRequest } from '@usex/nestjs-nhost'
import { uploadFile } from '@usex/nestjs-nhost/storage'
export async function document(ctx: NhostRequest, stream: Readable) {
  const file = await uploadFile(stream, 'document.pdf', 4_000_000, 'application/pdf')
  return ctx.client.storage.uploadFiles({ 'file[]': [file], 'bucket-id': 'default' })
}
```

## Security and pitfalls

The SDK buffers uploads. Treat presigned URLs like credentials. Do not infer access from paths or trust a client MIME type.

## Verify

Check oversize and truncated streams, verify owner round-trip bytes, deny a second user, then delete test files.
