# Public API and migration

Use the root entry point for Nest DI. Service decorators retain the official types. See [Choose a client](../README.md#choose-a-client) for constructor injection. Every injection decorator and token helper takes an optional connection name.

| Decorator | Provider key | Value |
| --- | --- | --- |
| InjectNhost | getNhostToken | NhostClient |
| InjectNhostAuth | getNhostAuthToken | NhostClient['auth'] |
| InjectNhostGraphQL | getNhostGraphQLToken | NhostClient['graphql'] |
| InjectNhostStorage | getNhostStorageToken | NhostClient['storage'] |
| InjectNhostFunctions | getNhostFunctionsToken | NhostClient['functions'] |
| InjectNhostAdmin | getNhostAdminToken | Privileged NhostClient |
| InjectNhostConnection | getNhostConnectionToken | NhostConnection |
| InjectNhostRequest | getNhostRequestToken | Request-scoped NhostRequest |

```ts
import { Injectable } from '@nestjs/common'
import { InjectNhostAuth, InjectNhostStorage, InjectNhostGraphQL, InjectNhostFunctions,
  InjectNhostConnection, type NhostConnection, type NhostClient } from '@usex/nestjs-nhost'
@Injectable()
export class Backend {
  constructor(
    @InjectNhostAuth() readonly auth: NhostClient['auth'],
    @InjectNhostStorage() readonly files: NhostClient['storage'],
    @InjectNhostGraphQL() readonly graph: NhostClient['graphql'],
    @InjectNhostFunctions() readonly jobs: NhostClient['functions'],
    @InjectNhostConnection() readonly project: NhostConnection,
  ) {}
}
```

`NhostRegistry.names()` lists configured roots. `get(name)` retrieves a connection. add and onModuleDestroy are used by Nest. `NhostConnection.connect(name, options)` creates one directly. Use client, request, rotate, admin and onModuleDestroy as described in [architecture](architecture.md) and [sessions](auth.md). Configuration types are NhostOptions, ProjectOptions, NhostAsyncOptions, NhostOptionsFactory, Verification and NhostClientOptions. RequestLike, NhostRequest, Identity and StoredSession model transport and identity. Service and Measurement describe telemetry.

## Entry points

| Subpath | Additional peers | Purpose |
| --- | --- | --- |
| /auth | None | [Guard, policies, cookie and parameter decorators](auth.md) |
| /session | None | [Session rotation, device revocation, OAuth and PAT exchange](server-sessions.md) |
| /authorization | None | [MFA, policy composition and ownership](server-sessions.md#access-policies) |
| /storage | None | [Bounded upload conversion](storage.md), [streaming and file checks](production-tools.md) |
| /outbox | None | [Durable jobs, PostgreSQL claims, retry and replay](delivery.md) |
| /codegen | graphql 16 | [Operation and Action generation, cost limits and schema drift](graphql-tools.md) |
| /cache | None | [Per-request batching and identity-scoped keys](graphql-tools.md) |
| /resilience | None | [Fetch retry, circuit breaker, timeout and bulkhead](production-tools.md#bound-upstream-work) |
| /operations | None | [Audit callbacks, inspection and health report](production-tools.md) |
| /cli | graphql 16 for schema commands | [Programmatic CLI entry point](production-tools.md#cli-and-diagnostics) |
| /events | None | [Webhook authentication](events.md), [handler discovery](delivery.md) |
| /graphql | graphql-ws 6, graphql 16 | [Subscriptions and safe errors](graphql.md), [typed queries and metadata](graphql-tools.md) |
| /health | @nestjs/terminus 11 or 12 | [Readiness](operations.md) |
| /metrics | prom-client 15 | [Metrics](operations.md) |
| /telemetry | @opentelemetry/api 1 | [Tracing](operations.md) |
| /testing | None | [Fixtures and testing module](testing.md) |
| Schematics | @angular-devkit/schematics 21 or 22, @babel/parser 7 | Code generation |

The database adapters accept bound client functions. Install and configure your own drivers. The library has no runtime dependency on configuration, queue, scheduling, cache, throttling or authentication plugins. Existing peer requirements apply only to the corresponding optional entry points.

Functions use the SDK directly through the root. Install @nestjs/testing for TestingModule and your choice of Nest GraphQL driver or multipart parser for application-level endpoints.

## Errors

Use `nhostError(error, service)` at service boundaries and catch NhostError. The code and optional upstreamStatus preserve useful classification. Configuration and missing connection failures map to 500, tenant to 404, authentication, webhook, expired and session to 401, authorization to 403, upload to 413, cancellation to 408, transport to 503 and timeout to 504. Upstream service errors default to 502 and preserve HTTP 4xx codes. The untouched SDK can throw FetchError with private body and headers. Apply the filter to HTTP routes.

```ts
import { Module } from '@nestjs/common'
import { APP_FILTER } from '@nestjs/core'
import { NhostExceptionFilter } from '@usex/nestjs-nhost'
@Module({ providers: [{ provide: APP_FILTER, useClass: NhostExceptionFilter }] })
export class HttpErrors {}
```

## Schematics

Run from the Nest workspace. Commit or review current changes before generation. Omit --module for src/app.module.ts.

```bash
npm install -D @angular-devkit/schematics @babel/parser@7
npx nest generate @usex/nestjs-nhost:setup --module apps/api/src/app.module.ts
npx nest generate @usex/nestjs-nhost:auth --module apps/api/src/app.module.ts
```

Setup adds a root import. Auth replaces only an untouched generated setup and installs an RS256 global guard. Configure NHOST_JWKS and align the generated project coordinates, issuer and algorithms with your backend before starting. The other generators are graphql, storage, service and testing. They write adjacent examples for explicit use. They do not automatically add application providers. The generator requires literal module metadata and fails on conflicting files.

## Migrating a direct SDK integration

Keep generated GraphQL types and request bodies. Move shared non-user options to forRoot or forRootAsync. Replace browser singletons in backend routes with verified request clients. Use createClient only in browser flows requiring automatic refresh. For an existing backend client use client and provide its routing settings separately for request clients. Use public createAPIClient exports from the auth, graphql, storage or functions SDK subpath when building a standalone SDK transport. Before enabling guards globally, configure trusted keys and explicitly identify public endpoints. Introduce privileged providers last.

