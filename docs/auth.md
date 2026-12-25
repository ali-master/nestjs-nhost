# Authentication and authorization

## Token verification and guards

Configure a project-specific verification key. Match [Nhost signing settings](https://docs.nhost.io/products/auth/jwt). Pin issuer and audience when the deployment issues them. An HTTPS JWKS URL enables JOSE remote key caching and key rotation. With asymmetric keys use only algorithms appropriate to the deployed keys. A symmetric project needs a strong server-only secret as bytes. Never use public key bytes as an HMAC secret. The example assumes typed session tokens, RS256 and an issuer with an audience. Change the settings to match the actual issuer.

```ts
import { Controller, Get, Module, UseGuards } from '@nestjs/common'
import { NhostModule } from '@usex/nestjs-nhost'
import { NhostAuthGuard, NhostPolicy, NhostRequireClaims, NhostRoles, NhostUserId } from '@usex/nestjs-nhost/auth'

@Controller('account')
@UseGuards(NhostAuthGuard)
export class Account {
  @Get() @NhostRoles('user') @NhostRequireClaims({ paid: true })
  @NhostPolicy(user => user.hasura['x-hasura-org-id'] !== undefined)
  read(@NhostUserId() id: string) { return { id } }
}

@Module({
  imports: [NhostModule.forRoot({ jwt: {
    key: new URL('https://auth.example.org/v1/.well-known/jwks.json'),
    algorithms: ['RS256'], issuer: 'https://auth.example.org', audience: 'documents',
    typ: 'nhost-session+jwt', clockTolerance: 5,
  } })], controllers: [Account],
})
export class AccountModule {}
```

`verifier(settings)(token, requestedRole)` also works outside Nest. Signature, exp and sub are mandatory. JOSE checks nbf when present. Signed x-hasura-user-id must equal sub. The namespace defaults to https://hasura.io/jwt/claims. The selected x-hasura-role must be in x-hasura-allowed-roles. With no selection the signed default applies. Hasura independently enforces row permissions. Distinguish anonymous Nhost accounts with valid tokens from unauthenticated callers.

Register `{ provide: APP_GUARD, useClass: NhostAuthGuard }` in a module importing the root to protect routes globally. `NhostRolesGuard` aliases the same guard. Method metadata overrides class defaults per key. `@NhostAuthenticated()` requires credentials, `@NhostOptionalAuth()` permits absence only when no authorization rule requires a user, and `@NhostPublic()` bypasses every guard rule. Public handlers do not get a verified identity. `@NhostProject('name')` switches connections. Mark verified webhook endpoints public only when their own guard is installed.

## Sessions and cookies

```ts
import type { NhostConnection, RequestLike, StoredSession } from '@usex/nestjs-nhost'
import { sessionCookie } from '@usex/nestjs-nhost/auth'

export async function login(c: NhostConnection, req: RequestLike, email: string, password: string) {
  const { client } = await c.request(req)
  const { body } = await client.auth.signInEmailPassword({ email, password })
  if (!body.session) return { challenge: body.mfa }
  return { cookie: sessionCookie('__Host-access', body.session.accessToken,
    { maxAge: body.session.accessTokenExpiresIn }) }
}

export async function rotate(c: NhostConnection, old: StoredSession,
  replaceIfCurrent: (oldId: string, next: StoredSession) => Promise<boolean>) {
  const next = await c.rotate(old.refreshToken)
  return replaceIfCurrent(old.refreshTokenId, next)
}
```

Send the cookie as Set-Cookie. Read it with `cookie: '__Host-access'`. Pass null to expire it. Defaults are HttpOnly, Secure, SameSite Strict and Path /. Validate the exact Origin and a CSRF token for unsafe cross-site flows. Keep refresh tokens in server-side storage behind an opaque session identifier. For an async store load a snapshot in middleware, expose a synchronous `requestStorage(req)` with get/set/remove, and persist changes using an atomic version check. Copy mutable sessions before sharing between request handlers. Never trust user data from a client-supplied JSON cookie.

The default header is Authorization with Bearer syntax. `header` changes its name. Headers take precedence over cookies. `extractToken` replaces both. A different stored access token causes rejection. Bearer-only clients have a verified identity and a null SDK session. `@NhostUser()` exposes the verified Identity, `@NhostClaims()` the signed payload, `@NhostRole()` the active role, `@NhostTenant()` the project, and `@NhostContext()` the full scope. `@NhostSession()` and `@NhostAccessToken()` contain sensitive values and must stay server-side.

No implicit refresh occurs by default. See [opaque sessions](server-sessions.md) for opt-in coordinated rotation. Rotation uses a fresh SDK client and deduplicates overlapping calls for the same project and refresh token in one connection. For multiple processes lock the session row, reload, rotate once, persist the replacement and release the lock. Never retry a consumed refresh token. Use a fresh request after rotation or sign-out. The identity checked by the guard stays bound to the original invocation. Invalidate persisted state on sign-out and expire the cookie.

## Official Auth surface

Use the injected Auth client directly. Keep each interactive sign-in on a request client. [SDK reference](https://docs.nhost.io/reference/javascript/nhost-js/main) and the installed auth declarations define request types and required platform settings.

| Flow | SDK methods and responsibilities |
| --- | --- |
| Password and anonymous | signUpEmailPassword, signInEmailPassword, signInAnonymous, deanonymizeUser, sendVerificationEmail |
| Magic links and OTP | signInPasswordlessEmail, signUpPasswordlessEmail, signInOTPEmail, verifySignInOTPEmail, signInPasswordlessSms, verifySignInPasswordlessSms. The browser follows a trusted redirect |
| OAuth, PAT and ID tokens | signInProviderURL, getProviderTokens, signInIdToken, linkIdToken, createPAT, signInPAT, tokenExchange, oauth2Token, oauth2Revoke. Keep PKCE verifier and state bound to the initiating browser |
| MFA and elevation | verifySignInMfaTotp, changeUserMfa, verifyChangeUserMfa, elevateTotp, elevateOTPEmail and elevateOTPSms. Complete the challenge before issuing a session |
| Passkeys | Use signInWebauthn or signUpWebauthn for a challenge. The browser calls navigator.credentials, then the backend forwards the response to verifySignInWebauthn or verifySignUpWebauthn |
| Profile | getUser, changeUserEmail, changeUserPhoneNumber, verifyChangeUserPhoneNumber, changeUserPassword, sendPasswordResetEmail. For metadata changes use a permission-controlled GraphQL mutation on your schema |
| Tokens | verifyToken, refreshToken, signOut, getJWKs. Inspect getUserSession and clearSession on the SDK client. Decoded SDK claims are informational only |

```ts
import type { NhostClient } from '@usex/nestjs-nhost'

export async function beginEmail(client: NhostClient, email: string) {
  return client.auth.signInPasswordlessEmail({ email })
}

export async function end(client: NhostClient) {
  const session = client.getUserSession()
  if (session) await client.auth.signOut({ refreshToken: session.refreshToken })
  client.clearSession()
}
```

