# Named connections, multi-tenancy and administration

Use static root registrations for separate dependency graphs. Use a dynamic tenant only when the project depends on the request. The [application](../sample/config.ts) combines a service root and a request allowlist. It supports a second project when all of its coordinates and trust settings are supplied.

```ts
import { Injectable, Module } from '@nestjs/common'
import { NhostModule, InjectNhost, type NhostClient, type ProjectOptions } from '@usex/nestjs-nhost'

@Injectable()
export class Mirror {
  constructor(@InjectNhost('archive') readonly archive: NhostClient) {}
}

@Module({ imports: [
  NhostModule.forRoot({ name: 'archive', subdomain: 'archive', region: 'eu-central-1' }),
  NhostModule.forRoot({ name: 'live', subdomain: 'live', region: 'us-east-1' }),
], providers: [Mirror] })
export class MirrorModule {}

export function routed(primary: ProjectOptions, partner: ProjectOptions) {
  return NhostModule.forRoot({ tenants: {
    projects: { primary, partner }, capacity: 2,
    resolve: req => String(req.headers['x-project'] ?? 'primary'),
  } })
}
```

An unknown key fails before transport. Use a distinct signing key or issuer and audience for each tenant. Validate membership too if users can belong to multiple projects. A header can select only an own property of the map. No project inherits another tenant’s credentials. Capacity defaults to 32. Zero disables reuse. LRU eviction drops references to stateless project clients and verifier caches. Custom singleton factories and connection disposal belong on named roots. A tenant resolution result never chooses a singleton service provider.

## Administrative access

```ts
import { Injectable } from '@nestjs/common'
import { InjectNhostAdmin, NhostModule, type NhostClient } from '@usex/nestjs-nhost'

export function privileged(secret: string) {
  return NhostModule.forRoot({ name: 'audit', admin: { adminSecret: secret } })
}

@Injectable()
export class AuditJob {
  constructor(@InjectNhostAdmin('audit') private readonly admin: NhostClient) {}
  async count() {
    return (await this.admin.graphql.request({
      query: '{ documents_aggregate { aggregate { count } } }',
    })).body.data
  }
}
```

Pass credentials from a trusted secret manager. With async registration explicitly enable the admin provider and resolve the admin object from the provider factory. The SDK’s withAdminSession applies to GraphQL, Storage and Functions. It does not create an Auth management API. Optional role and sessionVariables, such as a trusted user-id, allow server-selected impersonation. Never copy user input into them. For tenant jobs call `connection.admin(approvedKey)` after your own authorization check. Privileged injection is a developer boundary. Code with access to the registry or connection can request a configured admin client. Separate untrusted code into a different process.

