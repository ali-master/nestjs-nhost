---
name: nestjs-nhost
description: "Connect NestJS modules to Nhost with named providers and SDK configuration. Use when working on setup with @usex/nestjs-nhost and the 4.x JavaScript SDK."
license: MIT
---

# NestJS Nhost Setup

Inspect the installed @nhost/nhost-js version and the Nest module that owns the feature. Use the existing configuration provider. Register one dynamic root per name and export the same root when sharing. Inject the official client for application-level operations.

```ts
import { Injectable, Module } from '@nestjs/common'
import { NhostModule, InjectNhost, type NhostClient } from '@usex/nestjs-nhost'
@Injectable()
export class Status {
  constructor(@InjectNhost('backend') private readonly sdk: NhostClient) {}
  probe() { return this.sdk.auth.healthCheckGet() }
}
@Module({
  imports: [NhostModule.forRoot({ name: 'backend', subdomain: 'example', region: 'eu-central-1' })],
  providers: [Status],
})
export class Backend {}
```

## Security and pitfalls

Keep user sign-in out of singleton services. Supplying only a region or only a subdomain is invalid. Never place admin credentials in general middleware.

## Verify

Resolve the named provider in a TestingModule, check the GraphQL URL, and close the module.
