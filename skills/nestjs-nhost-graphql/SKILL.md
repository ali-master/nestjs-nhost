---
name: nestjs-nhost-graphql
description: "Query Hasura with typed Nhost operations or integrate Nest GraphQL resolvers. Use when working on graphql with @usex/nestjs-nhost and the 4.x JavaScript SDK."
license: MIT
---

# NestJS Nhost GraphQL

Identify whether the app calls Hasura or hosts a resolver. For outbound queries use the request SDK. Pass variables separately. For Apollo and Mercurius put req in the context. Install graphql-ws only for subscriptions.

```ts
import type { NhostRequest } from '@usex/nestjs-nhost'
export async function titles(ctx: NhostRequest, limit: number) {
  const { body } = await ctx.client.graphql.request<
    { documents: { title: string }[] }, { limit: number }
  >({ query: 'query List($limit:Int!){documents(limit:$limit){title}}',
       variables: { limit } })
  return body.data?.documents
}
```

## Security and pitfalls

Avoid forwarding untrusted headers, leaking FetchError bodies, or retrying failed mutations blindly. Use a subscription client per identity and dispose it.

## Verify

Compile the operation against generated schema types. Check a denied row and a partial error response.
