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


## Library layout

Applications import the [public entry points](api.md). Inside the library, import the defining file directly. This keeps the registry independent of the module that wires it and lets REST consumers omit optional adapters.

| Location under `lib/` | Responsibility |
| --- | --- |
| `nhost.module.ts`, `nhost.providers.ts` | Compose dynamic modules and build private configuration and public client providers |
| `nhost-registry.module.ts`, `services/` | Share one registry per Nest application and keep project, request and refresh state on its owning client or connection |
| `interfaces/`, `decorators/` | Define module, project and request contracts and named injection decorators |
| `auth/`, `events/` | Keep each feature's guard, metadata keys and route decorators together |
| `utils/` | Build tokens and SDK configuration, verify credentials, access execution context and convert uploads or errors |
| `errors/`, `filters/` | Define public errors and translate failures for the active Nest transport |
| `graphql/`, `health/`, `observability/`, `testing/` | Isolate subscription lifecycle, readiness, telemetry and test fixtures behind their respective package exports |

For example, `@InjectNhostStorage('files')` and the storage provider use the same token builder. The registry holds the connection, and the connection owns request isolation. Each class has its own file. Helpers that work on explicit inputs live in focused utility files.
