# GraphQL

## Calling Hasura

Inject `@InjectNhostGraphQL()` for anonymous operations. Use a verified client for user operations. The SDK accepts query objects, variables, operation names, request headers and signals. [Real mutations](../sample/documents.ts) use variables and owner presets.

```ts
import type { NhostRequest } from '@usex/nestjs-nhost'
import { partialData } from '@usex/nestjs-nhost/graphql'

type Result = { __typename: string }

export async function inspect(ctx: NhostRequest, signal: AbortSignal) {
  try {
    return (await ctx.client.graphql.request<Result>(
      { query: 'query Root { __typename }', operationName: 'Root' },
      { signal, headers: { 'x-operation': 'root' } })).body
  } catch (error) {
    return partialData(error, (value): value is Result =>
      !!value && typeof value === 'object' && '__typename' in value &&
      typeof value.__typename === 'string')
  }
}
```

The SDK throws FetchError for GraphQL errors even with HTTP 200. Preserve only validated data. `formatNhostError(error)` provides a safe response for resolver failures. Keep upstream extensions private. Use GraphQL Code Generator with typescript, typescript-operations and typed-document-node plugins. SDK 4.11 extracts text from the document location. For generated documents with stripped locations, print the AST and pass it in the request object.

```ts
import { print, type DocumentNode } from 'graphql'
import type { NhostRequest } from '@usex/nestjs-nhost'

export function execute<T, V extends Record<string, unknown>>(
  ctx: NhostRequest, document: DocumentNode, variables: V,
) {
  return ctx.client.graphql.request<T, V>({ query: print(document), variables })
}
```

## Receiving GraphQL requests

Apollo and Mercurius run inside Nest. The Nhost GraphQL service remains outbound. See [both code-first drivers](../sample/app.ts). For schema-first use `typePaths: ['src/**/*.graphql']` instead of autoSchemaFile, declare `type Query { titles: [String!]! }` and map `@Query('titles')`. Ensure context.req or context.request is the HTTP request. Field resolver guards require the appropriate Nest fieldResolverEnhancers configuration.

## Subscriptions

The SDK provides HTTP requests. Install graphql and graphql-ws for the optional transport and confirm the server supports graphql-transport-ws. Give each identity a separate owner. The access token supplier runs on every connection. It should obtain a fresh token from your session store. Invoke renew after successful rotation. Pass a compatible WebSocket implementation when the runtime lacks a native one.

```ts
import { NhostSubscriptions } from '@usex/nestjs-nhost/graphql'

export function watch(url: string, token: () => Promise<string>, receive: (data: unknown) => void) {
  const owner = new NhostSubscriptions(url, token)
  const stop = owner.client.subscribe({ query: 'subscription { documents { title } }' },
    { next: result => receive(result.data), error: () => receive(null), complete: () => stop() })
  return { renew: () => owner.renew(), close: async () => { stop(); await owner.onModuleDestroy() } }
}
```

Supply the owner through a Nest factory for automatic shutdown. A local protocol server tests renewal. Verify the protocol and permission settings against each target Hasura deployment.

