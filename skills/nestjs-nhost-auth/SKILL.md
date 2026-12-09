---
name: nestjs-nhost-auth
description: "Protect NestJS routes with verified Nhost sessions, cookies, JWT roles and claims. Use when working on auth with @usex/nestjs-nhost and the 4.x JavaScript SDK."
license: MIT
---

# NestJS Nhost Auth

Confirm the deployed signing algorithm, issuer and audience first. Set jwt on NhostModule.forRoot with a trusted key or HTTPS JWKS URL. Use NhostAuthGuard on each protected controller or via APP_GUARD. Require a role explicitly when access depends on one.

```ts
import { Controller, Get, UseGuards } from '@nestjs/common'
import { NhostAuthGuard, NhostRoles, NhostUserId } from '@usex/nestjs-nhost/auth'
@Controller('account')
@UseGuards(NhostAuthGuard)
export class Account {
  @Get()
  @NhostRoles('user')
  me(@NhostUserId() id: string) { return { id } }
}
```

## Security and pitfalls

Decoded tokens are untrusted. Do not return the session or refresh token. Enforce origin and CSRF checks on cookie writes. Rotation requires atomic persistence per user.

## Verify

Send missing, expired and invalid credentials and an ungranted role. Expect 401, 401, 401 and 403. Interleave two signed users and check IDs.
