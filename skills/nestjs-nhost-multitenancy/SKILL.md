---
name: nestjs-nhost-multitenancy
description: "Resolve allowlisted Nhost tenants with isolated JWT keys and bounded project caches. Use when working on multi-tenancy with @usex/nestjs-nhost and the 4.x JavaScript SDK."
license: MIT
---

# NestJS Nhost Multi-tenancy

Register separate roots for known named integrations. For request routing, map an incoming key to trusted configuration and verify the resulting token with that project’s settings. Set the cache capacity for the expected tenant count.

```ts
import { NhostModule, type ProjectOptions } from '@usex/nestjs-nhost'
export function tenants(east: ProjectOptions, west: ProjectOptions) {
  return NhostModule.forRoot({ tenants: {
    projects: { east, west }, capacity: 2,
    resolve: req => String(req.headers['x-project'] ?? '')
  } })
}
```

## Security and pitfalls

Never interpolate an incoming hostname into SDK URLs. Use distinct issuers or signing keys. Tenant lookup alone does not grant authorization. Keep admin credentials outside ordinary request clients.

## Verify

Reject an unknown key and a token issued for a different tenant. Interleave requests and confirm endpoint, claims, role and authorization headers.
