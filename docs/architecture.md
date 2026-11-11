# Getting started and architecture

Install the [required peers](../README.md#installation) in an existing Nest application. Import `reflect-metadata` before bootstrapping. Use `experimentalDecorators` and `emitDecoratorMetadata`. For TypeScript use `module: ESNext` and `moduleResolution: Bundler`, with a Node-compatible build. The published output uses explicit .js imports. SDK 4.11 declaration files include extensionless paths. Strict NodeNext projects should validate the SDK declarations separately.

```mermaid
flowchart LR
  Root[Root options] --> Registry[Application registry]
  Registry --> Service[Stateless service client]
  Registry --> Project[Trusted tenant lookup]
  Project --> Verify[Verify JWT and active role]
  Verify --> Request[Server client per request]
  Request --> Permission[Hasura permissions]
  Project --> Admin[Opt-in admin client]
```

## Dependency injection

A root creates the unmodified SDK via `createNhostClient` with memory storage and no automatic session processing. Use it for anonymous work or supply a dedicated service client. A request gets `createServerClient` with its own storage. The weak request map belongs to the connection. Calls within the same request share the SDK session. It can be collected once the request is released. There is no process-wide identity or AsyncLocalStorage requirement.

```ts
import { Injectable, Module } from '@nestjs/common'
import { InjectNhostRequest, NhostModule, type NhostRequest } from '@usex/nestjs-nhost'
const root = NhostModule.forRoot({ name: 'files' })

@Injectable()
export class Viewer {
  constructor(@InjectNhostRequest('files') private readonly request: NhostRequest) {}
  who() { return this.request.user?.id }
}

@Module({ imports: [NhostModule.forFeature(root)], providers: [Viewer] })
export class Feature {}
```

The same root instance may be re-exported across features. A request dependency makes its consumer request scoped. Standalone workers should inject the service client, or explicitly create a fresh request with `connection.request({headers:{}})`. For authenticated endpoints apply the guard even if the request provider is injected. Missing credentials still allow an anonymous scope. Close the Nest application to run `dispose`. When using `NhostConnection.connect` directly call `onModuleDestroy` yourself.

