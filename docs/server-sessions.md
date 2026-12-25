# Opaque sessions and policy composition

Use this opt-in path when a browser should receive an opaque cookie instead of an Nhost refresh token. Keep bearer-only APIs on the existing [request path](auth.md). The application chooses a database, cookie parser and CSRF controls.

## Register the store

Apply [schema.sql](schema.sql) to a private, untracked PostgreSQL schema. Restrict its search path and grant access only to the backend. Store payloads contain live credentials. Encrypt storage and backups, disable parameter logging and periodically delete expired rows in batches. The SQL store uses conditional writes. Keep session operations in autocommit mode so a rotation claim is visible across instances.

```ts
import { NhostModule, type Verification } from '@usex/nestjs-nhost'
import { postgresSessionStore } from '@usex/nestjs-nhost/session'
import { parseCookie } from 'cookie'

export function application(jwt: Verification, query: Parameters<typeof postgresSessionStore>[0]) {
  return NhostModule.forRoot({
    subdomain: 'example', region: 'eu-central-1', jwt, timeoutMs: 5000,
    session: {
      store: postgresSessionStore(query),
      ttlMs: 7 * 86400000,
      refreshThreshold: 60,
      resolve: req => {
        const cookie = req.headers.cookie
        if (Array.isArray(cookie)) throw new Error('Ambiguous cookie')
        return cookie ? parseCookie(cookie)['__Host-session'] : undefined
      },
    },
  })
}
```

For Redis, supply your existing driver's GET, EVAL and SCAN. SCAN must match the prefix and include every relevant primary on a cluster. Use TLS, authentication and private keys with a dedicated eviction policy. An example compatible with a client exposing these methods follows.

```ts
import { redisSessionStore } from '@usex/nestjs-nhost/session'

interface Redis {
  get(key: string): Promise<string | null>
  eval(script: string, count: number, ...args: string[]): Promise<unknown>
  scan(cursor: string, mode: 'MATCH', pattern: string): Promise<[string, string[]]>
}
export function sessions(redis: Redis) {
  return redisSessionStore({
    get: key => redis.get(key),
    eval: (script, keys, args) => redis.eval(script, keys.length, ...keys, ...args),
    async *scan(prefix) {
      let cursor = '0'
      do {
        const [next, keys] = await redis.scan(cursor, 'MATCH', prefix + '*')
        cursor = next
        yield* keys
      } while (cursor !== '0')
    },
  })
}
```

## Sign in and revoke

```ts
import type { NhostConnection, StoredSession, Identity } from '@usex/nestjs-nhost'
import { sessionCookie } from '@usex/nestjs-nhost/auth'

export async function signIn(connection: NhostConnection, session: StoredSession) {
  const handle = await connection.sessions().create(session)
  return sessionCookie('__Host-session', handle, { maxAge: 604800 })
}
export async function devices(connection: NhostConnection, verified: Identity) {
  const result = []
  for await (const info of connection.sessions().list(verified.id)) result.push(info)
  return result
}
export async function disconnect(connection: NhostConnection, verified: Identity, deviceId: string) {
  return connection.sessions().revokeDevice(verified.id, deviceId)
}
export async function logout(connection: NhostConnection, handle: string) {
  await connection.sessions().revoke(handle)
  return sessionCookie('__Host-session', null)
}
```

Pass the resulting cookie string to the HTTP adapter as Set-Cookie. Bind every handle to a single browser. Reject cross-origin writes, require CSRF protection and never accept client-supplied session objects. Obtain the session from a fresh SDK sign-in client. Applications with a tenant resolver must call `sessions(tenant)` with the same trusted tenant used during login. Avoid combining a handle with requestStorage or another bearer credential.

- Omitting `refreshThreshold` disables refresh. The value is in seconds. Use a threshold shorter than the access token lifetime.
- A single worker claims the old value before contacting Auth. Other requests wait about two seconds before returning a timeout. Losing the rotation or the owner process requires a fresh login. Revocation wins against a late refresh. The maximum stored lifetime stays fixed. The JWT verifier always decides request identity.
- `revokeAll(verified.id)` scans the current namespace. This can be expensive. Concurrent sign-ins may create new devices while the scan runs. The methods revoke local handles only. For upstream revocation call SDK signOut with the actual refresh token and handle the existing access token lifetime explicitly.

## PKCE and service tokens

```ts
import type { NhostClient } from '@usex/nestjs-nhost'
import { beginOAuth, completeOAuth, exchangeApiKey, type SessionStore } from '@usex/nestjs-nhost/session'

export function loginFlow(store: SessionStore, browserBinding: string, freshClient: () => NhostClient) {
  return {
    start: () => beginOAuth(store, browserBinding),
    callback: (state: string, code: string) => completeOAuth(freshClient(), store, browserBinding, state, code),
    service: (token: string) => exchangeApiKey(freshClient(), token),
  }
}
```

Derive the binding from the trusted project and a server-managed browser session. Keep the verifier on the server for five minutes. Pass the challenge to your Nhost provider flow. Carry state through a fixed allowlisted callback URL and verify it on return. A callback consumes state once, even on failure. Handle a missing session before setting cookies. The service flow exchanges an Nhost personal access token. Never expose a PAT or accept an arbitrary application API key as an Nhost token.

## Access policies

```ts
import { Controller, Get, UseGuards } from '@nestjs/common'
import { NhostAuthGuard, type Policy } from '@usex/nestjs-nhost/auth'
import { NhostRequireMfa, NhostCan, NhostOwnsResource, allOf, anyOf, requirePolicy } from '@usex/nestjs-nhost/authorization'

export function reports(ownerOf: (id: string) => Promise<string | undefined>) {
  const staff: Policy = user => user.role === 'staff'
  @Controller('reports')
  @UseGuards(NhostAuthGuard)
  @NhostRequireMfa('amr', 'mfa')
  class Reports {
    @Get(':id')
    @NhostCan('read', 'Report', user => ({ can: () => user.claims.suspended !== true }))
    @requirePolicy(allOf(anyOf(staff, user => user.role === 'editor'), user => user.claims.active === true))
    @NhostOwnsResource(ctx => ownerOf(ctx.switchToHttp().getRequest().params.id))
    read() { return { allowed: true } }
  }
  return Reports
}
```

Configure an MFA marker your issuer actually signs after verification. A marker showing enrollment alone is insufficient. Supply an ability factory if your app already has one. Class and method policies accumulate. `NhostPublic` explicitly bypasses them. Resolve ownership from authoritative storage in the correct tenant and enforce ownership again in the write transaction or Hasura permissions. `inspectPermissions(user)` returns role information and attribute names for trusted diagnostics.
