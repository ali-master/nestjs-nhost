# Configuration, Cloud and self-hosting

Each root accepts every [NhostClientOptions field](https://docs.nhost.io/reference/javascript/nhost-js/main). Use both `subdomain` and `region` for Cloud. An explicit service URL wins for that service. With neither coordinate the SDK uses its local HTTPS hostnames. A partial override leaves other services on their SDK defaults. Always supply all four URLs for isolated self-hosting.

```ts
import { ConfigModule, ConfigService } from '@nestjs/config'
import { NhostModule } from '@usex/nestjs-nhost'

export const cloud = NhostModule.forRootAsync({
  imports: [ConfigModule], inject: [ConfigService], name: 'cloud',
  useFactory: (config: ConfigService) => ({
    subdomain: config.getOrThrow<string>('nhost.subdomain'),
    region: config.getOrThrow<string>('nhost.region'),
    timeoutMs: 4000,
  }),
})
```

```ts
import { NhostModule, type NhostOptionsFactory } from '@usex/nestjs-nhost'

export class Direct implements NhostOptionsFactory {
  createNhostOptions() {
    return {
      authUrl: 'http://127.0.0.1:14009/v1',
      storageUrl: 'http://127.0.0.1:15009/v1',
      functionsUrl: 'http://127.0.0.1:13009',
      graphqlUrl: 'http://127.0.0.1:18089/v1/graphql',
    }
  }
}
export const selfHosted = NhostModule.forRootAsync({ useClass: Direct })
```

For `useExisting: Direct` import a module exporting Direct. Choose exactly one source. Provide `name`, `global` and `admin: true` for privileged token registration at the outer async level. Keep resolved options consistent with the registration name.

| Settings | Defaults and constraints |
| --- | --- |
| name, global | default, false. Letters, digits, dot, underscore and hyphen |
| authUrl, graphqlUrl, storageUrl, functionsUrl | Absolute HTTP(S) base URLs without credentials, query strings or fragments. Use HTTPS beyond local development |
| client, clientFactory, dispose | Supply one trusted singleton or its async constructor. Factory receives SDK options. A prebuilt client owns its transport and middleware. Supply separate request URLs as needed |
| storage, requestStorage | SDK synchronous singleton backend and independent per-request factory. Fresh memory by default |
| configure, fetch | SDK configuration hooks then terminal fetch. Use the supplied next function in middleware. A custom fetch must honor AbortSignal and reject redirects |
| timeoutMs | Disabled by default or zero. Positive integer at most 2147483647. Composes with a caller signal |
| jwt, header, cookie, extractToken, context | [Credential rules](auth.md). No JWT key, cookie or custom extractor by default |
| tenants, admin | Disabled. [Project isolation](tenancy.md) |
| logger, observe, correlationId | Disabled. [Operations](operations.md) |

```ts
import { createNhostClient } from '@nhost/nhost-js'
import { withHeadersMiddleware } from '@nhost/nhost-js/fetch'
import { NhostModule } from '@usex/nestjs-nhost'

export const service = NhostModule.forRoot({
  clientFactory: options => createNhostClient(options),
  configure: [({ functions }) => functions.pushChainFunction(
    withHeadersMiddleware({ 'x-client': 'catalog' })
  )],
  fetch: (url, init) => fetch(url, init),
  timeoutMs: 0,
})
```

A terminal fetch receives authenticated requests including privileged requests. Do not log request objects or pass them to untrusted hosts. SDK configuration callbacks on normal clients are trusted code. Admin clients get separate admin middleware. In custom domains preserve service path prefixes. Direct Hasura typically exposes /v1/graphql, while the managed gateway uses /v1.

