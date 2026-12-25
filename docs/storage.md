# Storage

The SDK uses multipart fields `file[]`, `metadata[]` and `bucket-id`. The [Express and Fastify adapters](../sample/uploads.ts) apply count and byte limits before forwarding. `uploadFile` accepts Uint8Array including Buffer, Blob, File and binary Node Readable. Default ceiling is 8 MiB per file. Truncation reported by Fastify is rejected. This helper buffers streams. See [streaming upload and download](production-tools.md) for larger objects. Budget for source chunks plus the resulting File and SDK multipart buffers. Limit concurrent uploads and validate content independently of MIME headers.

```ts
import type { NhostRequest } from '@usex/nestjs-nhost'
import { uploadFile } from '@usex/nestjs-nhost/storage'

export async function save(ctx: NhostRequest, avatar: Buffer, pdf: Blob, signal: AbortSignal) {
  const files = [await uploadFile(avatar, 'avatar.png', 1000000, 'image/png'),
    await uploadFile(pdf, 'contract.pdf', 4000000)]
  return (await ctx.client.storage.uploadFiles({
    'bucket-id': 'default', 'file[]': files,
  }, { signal })).body.processedFiles
}

export async function preview(ctx: NhostRequest, id: string) {
  const api = ctx.client.storage
  const headers = await api.getFileMetadataHeaders(id)
  const image = await api.getFile(id, { w: 240, h: 240, q: 85 })
  return { headers: headers.headers, stream: image.body.stream() }
}

export async function signed(ctx: NhostRequest, id: string) {
  return (await ctx.client.storage.getFilePresignedURL(id)).body.url
}
```

Validate IDs before use, as the [download routes](../sample/documents.ts) do with ParseUUIDPipe. getFile returns a Blob, so streaming the resulting body reduces response copies but still requires SDK buffering. Use replaceFile to update a file and deleteFile to remove it. Catch errors and map with `nhostError(error, 'storage')`. Broken metadata and orphan cleanup operations are privileged maintenance tasks.

Visibility comes from Hasura storage.files permissions. Public access requires a public select rule. A direct URL is the configured storage base followed by /files/ and an encoded UUID. Prefer SDK-authenticated downloads for private material. Enable presigning on the intended bucket only, set short expiration and avoid logging signed URLs. The [local metadata](../scripts/local.mjs) sets ownership from the signed user ID.

