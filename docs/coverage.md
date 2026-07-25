# Capability and verification matrix

Scope follows the [JavaScript SDK](https://docs.nhost.io/reference/javascript/nhost-js/main) 4.11.0 public exports and the [platform](https://github.com/nhost/nhost). The test column distinguishes planned checks from evidence. Cloud integration tested only after a real remote run. No Cloud run yet.

| Area | Classification | Test plan |
| --- | --- | --- |
| Root, async, feature modules, providers, guards, roles, claims, request isolation, cookies, tenancy | Native NestJS integration | Nest and concurrency |
| Auth email/password, anonymous, email OTP, passwordless email/SMS, MFA/TOTP, elevation, PAT, ID token, OAuth2, PKCE, account changes, verification, exchange, refresh, sign-out | Available through the injected SDK | Auth smoke and SDK declarations |
| OAuth redirect, passkey ceremony, browser storage | Browser-only functionality | Browser consumer |
| Session persistence, verified JWT identity, JWKS rotation and admin middleware | Server-side API | Local keys and headers |
| GraphQL operations and typed documents, partial responses, headers, signal | Available through the injected SDK | SDK transport |
| HTTP subscriptions via the core SDK, ORM, provisioning, Run and AI management | Unsupported by the current official SDK | Outside SDK |
| WebSocket subscriptions, Apollo, Mercurius, Terminus, tracing, metrics, multipart adapters | Optional integration | Adapter tests |
| Storage file CRUD, presigning, transformation parameters, metadata, bucket selection | Available through the injected SDK | Upload and read back |
| Bounded stream conversion, webhook header authentication and testing helpers | Native NestJS integration | Unit |
| Functions fetch and post, query strings, deadlines | Available through the injected SDK | Echo handler |
| Hasura permissions, file visibility, Actions, event retries, cron, auth hooks, Postgres, secrets, self-hosting, Run, AI | Infrastructure responsibility | Compose and deployment guides |

## Design decisions

Use named injection like [TypeORM](https://github.com/nestjs/typeorm) and [Bull](https://github.com/nestjs/bull), async providers like [Config](https://github.com/nestjs/config) and [Cache](https://github.com/nestjs/cache-manager), and isolate [Terminus](https://github.com/nestjs/terminus) and [GraphQL](https://github.com/nestjs/graphql) adapters. [MCP](https://github.com/nestjs/mcp), [Temporal](https://github.com/ali-master/nestjs-temporal) and the original workflow integration motivate explicit decorators and lifecycle ownership. Nhost has no worker to register. [Refine's Nhost adapter](https://www.npmjs.com/package/@refinedev/nhost) addresses frontend data access. A browser session singleton cannot isolate Nest requests. Use the unmodified SDK type, server storage per request and a separate explicit privileged provider. No process-wide registry or environment lookup.
