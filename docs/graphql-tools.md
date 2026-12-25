# Typed GraphQL tools

Use a schema exported for the intended role. Keep administrative metadata out of the web bundle. The CLI loads the existing optional `graphql` peer for schema commands. The GraphQL entry point also exports the subscription client and requires `graphql-ws`.

## Generate a typed operation

Save a minimal schema as `schema.graphql` and the query as `book.graphql`.

```graphql
type Query { book(id: ID!): Book! }
type Book { title: String! }
type Mutation { submit(title: String!): Book! }
```

```graphql
query Book($id: ID!) {
  book(id: $id) { title }
}
```

```bash
npx nestjs-nhost codegen schema.graphql book.graphql book.ts
npx nestjs-nhost drift previous.graphql schema.graphql
npx nestjs-nhost generate action schema.graphql submit
```

Each operation must be named. Generated TypeScript contains the variables, result and a document for the official client. Custom scalars use `unknown`. Validate them at runtime. Use [The Guild's generator with Nhost](https://docs.nhost.io/products/graphql/guides/codegen-nhost) in your own project for custom mappings. The drift command reports breaking and dangerous changes and exits nonzero on breaking changes. Output files use exclusive creation. Generate into an empty staging directory in CI.

For the generated Action controller, provide a concrete implementation of `ActionHandler` in Nest with a runtime parser and an executor. Bind `NHOST_WEBHOOK`, configure the Action in Hasura and register the generated controller. The generator assumes a single top-level Action with the selected field name.

```ts
import type { NhostRequest } from '@usex/nestjs-nhost'
import { NhostQueryService, type TypedOperation, type QueryCache } from '@usex/nestjs-nhost/graphql'
import { batchLoader } from '@usex/nestjs-nhost/cache'
import { queryCost } from '@usex/nestjs-nhost/codegen'

type Book = { title: string }
export function catalog(ctx: NhostRequest, doc: TypedOperation<{book: Book}, {id: string}>, cache?: QueryCache) {
  const graphql = new NhostQueryService(ctx, 200)
  const fields = queryCost(doc, 200)
  return { fields, read: (id: string) => graphql.query(doc, {id}, cache) }
}
export function authors(load: (ids: readonly string[]) => Promise<Map<string, string>>) {
  return batchLoader(async (keys: readonly string[]) => {
    const rows = await load(keys)
    return keys.map(key => rows.get(key))
  })
}
```

Create one service and batch loader per verified request. Pass `BookDocument` from the generated file as `doc`. The query service coalesces identical pending operations. `mutate(document, variables)` never uses the query cache. Rebuild loaders after writes. Use pure queries, valid JSON variables and a trusted cache. The library only provides the cache contract. The consumer controls storage, invalidation and TTL. Change the namespace for every project, schema or permission change. Keys hash tenant, subject, role, bearer, operation and variables. Keep expiry below the authorization lifetime. Do not cache session-sensitive results when permissions can change independently.

The complexity check bounds field and fragment expansion and depth. Set row and pagination limits in Hasura as well.

## Inspect permissions and metadata

```ts
import { NhostMetadataService, tablePermissions } from '@usex/nestjs-nhost/graphql'

export async function inspect(execute: ConstructorParameters<typeof NhostMetadataService>[0]) {
  const service = new NhostMetadataService(execute)
  const consistency = await service.check()
  const metadata = await service.export()
  return { consistency, metadata }
}
export function directRules(metadata: Parameters<typeof tablePermissions>[0]) {
  return tablePermissions(metadata, 'editor')
}
```

The operator supplies the private Hasura metadata transport. Validate its response before inspection. Exported metadata can include sensitive configuration. The inspector reports explicit table rules and cannot infer permission outcomes for a particular row or inherited role. Use `replace(metadata, resourceVersion)` only after review, backup and staging checks. It submits a versioned replace with inconsistent metadata disallowed.

## Subscription handlers

```ts
import { NhostSubscriptions, OnNhostSubscription, bindSubscriptions } from '@usex/nestjs-nhost/graphql'
export function watch(socket: NhostSubscriptions, consume: (result: unknown) => void, fail: (reason: unknown) => void) {
  class Handler {
    @OnNhostSubscription({query:'subscription Latest { books(limit: 1) { title } }'})
    latest(result: unknown) { consume(result) }
  }
  return bindSubscriptions(socket, new Handler(), fail)
}
```

Create a socket per identity. Call the returned disposer at disconnect. See [renewal and shutdown](graphql.md). Handle callback errors in `fail` and limit concurrent processing in the application.
