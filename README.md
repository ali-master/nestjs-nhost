<p align="center">
    <img src="assets/logo.svg" width="124" height="124" alt="Folded N in coral and indigo">
</p>

# NestJS Nhost

Inject the official Nhost SDK into NestJS. Give each authenticated request its own client, verify Hasura roles, and keep privileged operations explicit.

![Community](https://img.shields.io/badge/integration-community-7359e5)
![Nest](https://img.shields.io/badge/NestJS-11%20%7C%2012-e43366)
![Node](https://img.shields.io/badge/Node.js-%3E%3D22.13-357d51)
![MIT](https://img.shields.io/badge/license-MIT-4053aa)

## Installation

```bash
npm install @usex/nestjs-nhost
```

This is the intended registry command after release. For an unpublished checkout, run `npm ci && npm pack` in the checkout and install the resulting local tarball in the consumer. Use Node.js 22.13 or later. Required peers are `@nestjs/common` and `@nestjs/core` 11 or 12, `@nhost/nhost-js` ^4.11.0, `reflect-metadata` ^0.2.2 and `rxjs` ^7.8.1. See [optional peers](docs/api.md) for adapters.

## Agent skills

Once the repository is public, the intended installation command is

```bash
npx skills add ali-master/nestjs-nhost --skill "nestjs-nhost*"
```

## Quick start

```ts
import { Injectable, Module } from '@nestjs/common'
import { InjectNhost, NhostModule, type NhostClient } from '@usex/nestjs-nhost'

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

@Module({
  imports: [NhostModule.forRoot({ subdomain: 'my-project', region: 'eu-central-1' })],
  providers: [Catalog],
  exports: [Catalog],
})
export class CatalogModule {}
```

Replace the project coordinates and allow the anonymous operation in Hasura. For user operations, inject `@InjectNhostRequest()` or read `@NhostContext()` after the [authentication guard](docs/auth.md). Enable decorator metadata and use TypeScript bundler resolution with SDK 4.11.

## Features

| Need | Use |
| --- | --- |
| Anonymous queries or background jobs | `@InjectNhost()` and service decorators |
| Verified REST routes or resolvers | `NhostAuthGuard`, roles, claims and policies |
| Multiple projects | Named roots and allowlisted request routing |
| Private documents | Bounded uploads, SDK downloads and presigning |
| Notifications and event delivery | Authenticated Functions requests and inbound header verification |
| Operations | Optional Terminus, OpenTelemetry and Prometheus adapters |

## Configuration

Use cloud coordinates, all four service URLs or the SDK’s local CLI defaults. `forRootAsync` accepts a Nest factory, class or existing provider. No library environment variables are required. Administrative access requires explicit credentials. See [configuration](docs/configuration.md).

## Documentation

- [Getting started, architecture and dependency injection](docs/architecture.md)
- [Authentication, sessions, verification and authorization](docs/auth.md)
- [Named projects, multi-tenancy and administration](docs/tenancy.md)
- [GraphQL and subscriptions](docs/graphql.md) · [Storage](docs/storage.md) · [Functions and serverless](docs/functions.md)
- [Events, Actions and webhooks](docs/events.md) · [PostgreSQL and platform boundaries](docs/platform.md)
- [Express, Fastify and other transports](docs/transports.md) · [Health, observability and performance](docs/operations.md)
- [Testing and troubleshooting](docs/testing.md) · [Security](SECURITY.md) · [Migration and API](docs/api.md)
- [Feature coverage and research](docs/coverage.md) · [Local development](docs/local-development.md)

## Examples

The [document application](sample/README.md) runs on Express with Apollo or Fastify with Mercurius. It has sign-in, private documents, a resolver, a role gate, event receipts and a standalone job.

## Local development

```bash
npm ci
npm run local -- dev
npm run sample
```

## Testing

```bash
npm run typecheck
npm run lint
npm run coverage
npm run local -- test
npm run test:local
npm run test:sample
npm run test:pack
```

## Contributing

See the [contribution guide](CONTRIBUTING.md) and [code of conduct](CODE_OF_CONDUCT.md).

## License

[MIT](LICENSE) © Ali Torki. Independent community project. NestJS and Nhost are trademarks of their respective owners.

