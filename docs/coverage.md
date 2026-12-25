# Capability and verification matrix

Scope follows the [JavaScript SDK](https://docs.nhost.io/reference/javascript/nhost-js/main) 4.11.0 public exports and the [platform](https://github.com/nhost/nhost). Evidence applies to the commands listed in [testing](testing.md). Cloud integration tested — none. No Cloud credentials are required by the default suite.

| Area | Classification | Verification |
| --- | --- | --- |
| Root, async, feature modules, providers, guards, roles, claims, request isolation, cookies, tenancy | Native NestJS integration | Nest testing module, 64 concurrent scopes, two tenant keys, HTTP and resolver tests |
| Auth email/password, anonymous, email OTP, passwordless email/SMS, MFA/TOTP, elevation, PAT, ID token, OAuth2, PKCE, account changes, verification, exchange, refresh, sign-out | Available through the injected SDK | Local integration tested for password signup, sign-in, rotation and sign-out. Other methods checked in public declarations only |
| OAuth redirect, passkey ceremony, browser storage | Browser-only functionality | Browser ceremony untested |
| Session persistence, verified JWT identity, JWKS rotation and admin middleware | Server-side API | HMAC and local multi-key JOSE tests, admin headers and negative role tests. No live remote JWKS rotation |
| GraphQL operations and typed documents, partial responses, headers, signal | Available through the injected SDK | Local integration tested for document queries and mutations. Partial failure tested with SDK transport. Generated documents depend on the consumer schema |
| HTTP subscriptions via the core SDK, ORM, provisioning, Run and AI management | Unsupported by the current official SDK | Outside SDK |
| WebSocket subscriptions, Apollo, Mercurius, Terminus, tracing, metrics, multipart adapters | Optional integration | Local integration tested for Express/Apollo and Fastify/Mercurius. Loopback graphql-ws renewal. Local metrics and tracer tests without an external collector |
| Storage file CRUD, presigning, transformation parameters, metadata, bucket selection | Available through the injected SDK | Local integration tested for multiple uploads, owner-only download, denial, presigning and deletion. Transformations and maintenance declared by SDK |
| Bounded stream conversion, webhook header authentication and testing helpers | Native NestJS integration | Unit |
| Functions fetch and post, query strings, deadlines | Available through the injected SDK | Local integration tested for /report GET and authenticated POST. Abort and deadline tests use a controlled transport |
| Hasura permissions, file visibility, Actions, event retries, cron, auth hooks, Postgres, secrets, self-hosting, Run, AI | Infrastructure responsibility | Local integration tested for Hasura owner rules and isolated Compose projects. HTTP deliveries simulated. Trigger provisioning, Run and AI untested |

## Design decisions

Use named injection like [TypeORM](https://github.com/nestjs/typeorm) and [Bull](https://github.com/nestjs/bull), async providers like [Config](https://github.com/nestjs/config) and [Cache](https://github.com/nestjs/cache-manager), and isolate [Terminus](https://github.com/nestjs/terminus) and [GraphQL](https://github.com/nestjs/graphql) adapters. [MCP](https://github.com/nestjs/mcp), [Temporal](https://github.com/ali-master/nestjs-temporal) and the original workflow integration motivate explicit decorators and lifecycle ownership. Nhost has no worker to register. [Refine's Nhost adapter](https://www.npmjs.com/package/@refinedev/nhost) addresses frontend data access. A browser session singleton cannot isolate Nest requests. Use the unmodified SDK type, server storage per request and a separate explicit privileged provider. No process-wide registry or environment lookup.

## Unreleased additions

| Surface | Local verification | Application responsibility |
| --- | --- | --- |
| Opaque session handles and MFA rules | Parallel rotations and revocation tests, PostgreSQL and Redis conditional writes | Browser cookies, browser sign-in, session lifetime and upstream policy |
| Event registry and outbox | Nest discovery, deduplication, SQL leases, retry and replay | Webhook provisioning, worker schedule, durable downstream idempotency |
| Typed documents, Actions and metadata | Compiler and packed consumer, mock transport and metadata command tests | Role-specific schema, deployed metadata and runtime parsers |
| Streaming Storage | Local file creation, owner download and cross-user denial | Quarantine, antivirus, transformations, quota reconciliation |
| Diagnostics, audit and fetch policy | CLI and local simulation | Collector availability, budget tuning, operator access |
| Cloud | No project credentials supplied | Run the opt-in Cloud check against a dedicated project before release |
