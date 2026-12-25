<p align="center">
  <img src="assets/logo.svg" width="96" height="96" alt="NestJS Nhost">
</p>

# NestJS Nhost

Use the official Nhost JavaScript SDK in NestJS. Verify an access token once, then call GraphQL, Storage or Functions with the caller’s identity and active Hasura role. Each request gets its own SDK session.

[![npm](https://img.shields.io/npm/v/@usex/nestjs-nhost?label=npm)](https://www.npmjs.com/package/@usex/nestjs-nhost)
![NestJS 11 and 12](https://img.shields.io/badge/NestJS-11%20%7C%2012-e43366)
![Node.js 22.13 or later](https://img.shields.io/badge/Node.js-%E2%89%A522.13-357d51)
[![MIT](https://img.shields.io/badge/license-MIT-4053aa)](LICENSE)

[Quick start](#quick-start) · [Choose a client](#choose-a-client) · [Run the sample](#run-the-sample) · [Guides](#guides) · [API reference](docs/api.md)

This is an independent community integration. The quick start works with [v0.1.0](https://github.com/ali-master/nestjs-nhost/releases/tag/v0.1.0). Features under [Unreleased](#unreleased) require a build from source.

## Installation

In an existing NestJS 11 or 12 application running Node.js 22.13 or later, install the integration and its SDK peer.

```bash
npm install @usex/nestjs-nhost @nhost/nhost-js@^4.11.0
```

Keep `@nestjs/common` and `@nestjs/core` on the same major. Nest starters typically include the other required peers, `reflect-metadata@^0.2.2` and `rxjs@^7.8.1`. See [TypeScript settings](docs/architecture.md) and [optional peers by entry point](docs/api.md#entry-points).

## Quick start

Build a protected `GET /me` route without creating database tables or configuring an admin client.

### 1. Register the project and protect the route

This example uses a Cloud project with an **HS256** signing secret. Set `NHOST_SUBDOMAIN`, `NHOST_REGION` and `NHOST_JWT_SECRET` in your server environment. Use the actual signing key of at least 32 bytes and keep it out of source control. For asymmetric signing, use the [HTTPS JWKS configuration](docs/auth.md#token-verification-and-guards) instead. Pin issuer and audience when your project issues them.

Add the following to `src/app.module.ts`. If you already have an app module, merge its imports and controllers.

```ts
import { Controller, Get, Module, UseGuards } from '@nestjs/common'
import { NhostModule } from '@usex/nestjs-nhost'
import { NhostAuthGuard, NhostRole, NhostUserId } from '@usex/nestjs-nhost/auth'

function required(name: string) {
  const value = process.env[name]
  if (!value) throw new Error(`Missing ${name}`)
  return value
}

@Controller('me')
@UseGuards(NhostAuthGuard)
class MeController {
  @Get()
  me(@NhostUserId() id: string, @NhostRole() role: string) {
    return { id, role }
  }
}

@Module({
  imports: [
    NhostModule.forRoot({
      subdomain: required('NHOST_SUBDOMAIN'),
      region: required('NHOST_REGION'),
      jwt: {
        algorithms: ['HS256'],
        key: new TextEncoder().encode(required('NHOST_JWT_SECRET')),
      },
    }),
  ],
  controllers: [MeController],
})
export class AppModule {}
```

### 2. Verify both paths

Start Nest with `npm run start:dev`. In another terminal, set `NHOST_ACCESS_TOKEN` to a signed-in user’s access token and run both requests.

```bash
curl -i http://localhost:3000/me
curl -i -H "Authorization: Bearer $NHOST_ACCESS_TOKEN" http://localhost:3000/me
```

The first request should return **401**. The second should return **200** with the verified user ID and the active role, for example `{"id":"a69d93a7-b545-4045-8af9-af516cbfafac","role":"user"}`.

### 3. Query as the signed-in user

The [document sample](sample/documents.ts) has a `documents` table with owner permissions. Adapt the selection to your schema. Register this controller alongside `MeController` in the same module. The guard populates `@NhostContext()` and Hasura checks which rows the caller can read.

```ts
import { BadGatewayException, Controller, Get, UseGuards } from '@nestjs/common'
import type { NhostRequest } from '@usex/nestjs-nhost'
import { NhostAuthGuard, NhostContext } from '@usex/nestjs-nhost/auth'

@Controller('documents')
@UseGuards(NhostAuthGuard)
export class DocumentsController {
  @Get()
  async list(@NhostContext() { client }: NhostRequest) {
    const { body } = await client.graphql.request<{
      documents: { id: string; title: string }[]
    }>({
      query: 'query Documents { documents(limit: 20, order_by: {id: asc}) { id title } }',
    })
    if (body.errors?.length || !body.data) throw new BadGatewayException()
    return body.data.documents
  }
}
```

## Choose a client

| Where the call runs | Use | Identity |
| --- | --- | --- |
| Guarded controller or resolver | `@NhostContext()` | Verified caller via `context.client` |
| Request-scoped provider | `@InjectNhostRequest()` | Current request, including an optional user |
| Public query or standalone job | `@InjectNhost()` | Shared project client, anonymous by default |
| Privileged maintenance job | `@InjectNhostAdmin()` | Explicitly configured admin client |

Never sign a user into the shared client. Keep user credentials inside the request and expose only the response fields the caller needs. A bearer token can produce a verified `user` while `session` remains `null`.

For example, inject the shared client into a provider for a public query. Register the provider in the module that imports `NhostModule` and allow this operation for the anonymous role.

```ts
import { Injectable } from '@nestjs/common'
import { InjectNhost, type NhostClient } from '@usex/nestjs-nhost'

@Injectable()
export class Catalog {
  constructor(@InjectNhost() private readonly nhost: NhostClient) {}

  async rootType() {
    const { body } = await this.nhost.graphql.request<{ __typename: string }>({
      query: 'query Catalog { __typename }',
    })
    return body.data?.__typename
  }
}
```

## Run the sample

Try the [document service](sample/README.md) with a local Nhost stack. From a repository checkout with Docker Compose 2.24.4 or newer, run the following commands.

```bash
npm ci
npm run local -- dev
npm run sample
```

In another terminal, run `curl -i http://127.0.0.1:3000/ready` to check the four services. Follow the [sample walkthrough](sample/README.md) to sign in, create documents, query titles and download a private file.

| To run | Command |
| --- | --- |
| Fastify and Mercurius instead of Express and Apollo | `npm run sample -- --fastify` |
| A standalone background job | `npm run worker` |
| Both HTTP adapters against an isolated stack | `npm run local -- test && npm run test:sample` |
| Stop the development or test stack | `npm run local -- dev stop` or `npm run local -- test stop` |

## Guides

| Task | Start here |
| --- | --- |
| Configure Cloud, self-hosted URLs or an async factory | [Configuration](docs/configuration.md) · [Dependency injection](docs/architecture.md) |
| Verify tokens, enforce roles or manage cookies | [Authentication](docs/auth.md) · [Transport setup](docs/transports.md) |
| Route tenants to named projects | [Tenancy and admin access](docs/tenancy.md) |
| Read data or subscribe to changes | [GraphQL and subscriptions](docs/graphql.md) |
| Upload, download or presign private files | [Storage](docs/storage.md) |
| Invoke a function or receive a Hasura webhook | [Functions](docs/functions.md) · [Events and Actions](docs/events.md) |
| Monitor dependencies and trace requests | [Health, metrics and tracing](docs/operations.md) |
| Mock the SDK or debug a failed request | [Testing and troubleshooting](docs/testing.md) |
| Check support for a platform feature | [Platform boundaries](docs/platform.md) · [Coverage](docs/coverage.md) · [API and migration](docs/api.md) |

## Unreleased

These additions are available in the source checkout. Run `npm ci && npm pack` there and install the resulting `.tgz` in your application to try them before the next release.

| Capability | Working examples |
| --- | --- |
| Server sessions and authorization | [Coordinate refresh across workers, revoke devices and enforce ownership or MFA](docs/server-sessions.md) |
| Reliable event delivery | [Discover handlers and replay failed jobs with a PostgreSQL outbox](docs/delivery.md) |
| GraphQL tooling | [Generate typed operations, check schema drift and batch reads per user](docs/graphql-tools.md) |
| Streaming and resilience | [Validate uploads, stream files and bound retries](docs/production-tools.md) |
| CLI and diagnostics | [Check a project and generate an offline report](docs/production-tools.md#cli-and-diagnostics) |
| Integration testing | [Seed users and test permission matrices with isolated stores](docs/testing.md#isolated-test-fixtures) |

Your application supplies the database or Redis driver and owns queue workers, schedules, cache backends and transport policies. You can use these APIs without adding a Nest plugin for each service.

## Contributing

Run these checks from the repository root after `npm ci`. The packaging test installs the tarball in clean NestJS applications and needs registry access.

```bash
npm run typecheck
npm run lint
npm run coverage
npm run test:docs
npm run test:pack
```

See [local development](docs/local-development.md) for Docker profiles, [contributing](CONTRIBUTING.md) for the review process and the [code of conduct](CODE_OF_CONDUCT.md). Report vulnerabilities through the [security policy](SECURITY.md).

<details>
<summary>Optional coding agent skills</summary>

```bash
npx skills add ali-master/nestjs-nhost --skill "nestjs-nhost*"
```

</details>

## License

[MIT](LICENSE) © Ali Torki. NestJS and Nhost are trademarks of their respective owners.
