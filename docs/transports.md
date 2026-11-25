# Express, Fastify and other transports

| Transport | Request carrier | Verification |
| --- | --- | --- |
| Nest Express | HTTP req, Multer memory upload | Local application |
| Nest Fastify | Fastify request, multipart stream | Local application |
| Apollo | context.req | Local code-first resolver |
| Mercurius | context.req or context.request | Local code-first resolver |
| Schema-first GraphQL | Same guard and request carriers | Documented |
| WebSockets | Handshake request plus an object per message | Guard and local graphql-ws tests |
| Microservices | RPC context or custom request extractor | Context unit test |
| TestingModule | registerRequestByContextId or mock.request | DI tests |
| Standalone, workers and scheduled jobs | Named service client or explicit request | Local worker |
| Functions and monorepos | Application context and target module path | Handler and generator tests |

See [upload handlers](../sample/uploads.ts), [adapter bootstrap](../sample/app.ts) and the [standalone job](../sample/worker.ts). Register only the platform packages your own app uses. For Express upload files with the field name files. For Fastify register multipart before starting the server and drain each stream. Check CSRF before processing authenticated uploads.

```ts
import { NhostModule, type RequestLike, type Verification } from '@usex/nestjs-nhost'
export function rpc(jwt: Verification) {
  return NhostModule.forRoot({
    jwt,
    context: ctx => {
      const envelope = ctx.switchToRpc().getContext<{ request: RequestLike }>()
      return envelope.request
    },
  })
}
```

Never reuse one RPC request object for unrelated messages. The guard stores state on the handler envelope. WebSocket handlers need an object payload. Verify tokens again after reconnect and enforce expiration during long-lived subscriptions. Handle disconnect cleanup in the transport. If a custom carrier lacks HTTP request scope, use guard parameters or connection.request instead of injecting REQUEST.

