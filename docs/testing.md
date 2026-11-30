# Testing and troubleshooting

```ts
import { Test } from '@nestjs/testing'
import { NhostRegistry } from '@usex/nestjs-nhost'
import { NhostMockClient, NhostTestingModule } from '@usex/nestjs-nhost/testing'
export async function fixture() {
  const mock = new NhostMockClient()
  const app = await Test.createTestingModule({
    imports: [NhostTestingModule.forRoot(mock, 'primary')],
  }).compile()
  try {
    const c = app.get(NhostRegistry).get('primary')
    const user = await mock.session('owner', 2100000000, ['user'], { verified: true })
    const ctx = await c.request(mock.request(user))
    mock.reply({ data: { documents: [] } })
    await ctx.client.graphql.request({ query: '{ documents { title } }' })
    if (mock.calls.length !== 1) throw Error('Unexpected request count')
  } finally { await app.close() }
}
```

`mock.provider(name)` supplies a Nest value provider. For existing TestingModules call overrideProvider(getNhostToken(name)).useValue(mock.client). The queue accepts raw Responses or JSON plus status. Queue `{processedFiles:[]}` with 201 for uploads and an application JSON object for Functions. Test deterministic expiration with mock.session('reader', 1). Keys are per fixture. No framework-specific mocking API is required.

| Command | Evidence |
| --- | --- |
| npm run typecheck | Strict library, tests and sample |
| npm run coverage | Offline unit and loopback integration with all lib files included |
| npm run test:local | Real [test stack](local-development.md), creates test records |
| npm run test:sample | Both HTTP adapters and GraphQL servers, login, owner-only data and receipts |
| npm run test:cloud | Opt-in read-only Cloud health and GraphQL probe. Set NHOST_SUBDOMAIN and NHOST_REGION |
| npm run test:schematics | Repeat generation, preserve edits and compile |
| npm run test:docs | Compile every TypeScript fence and verify local links |
| npm run test:skills | Install in a disposable project via official CLI |
| npm run test:pack | Build and test the npm tarball in external consumers |

## Troubleshooting

- Missing Nest provider. Ensure the root is visible and the decorator has the right name. Async admin registration requires the outer admin flag.
- 401. Check Bearer syntax, signature, exp, subject and project issuer. Expired and invalid sessions require reauthentication or explicit rotation.
- 403. Verify role membership, custom claims and Hasura table permissions. A valid user can still be denied a row.
- GraphQL returned 200 with errors. Catch FetchError, validate partial data and return a sanitized application error.
- 404 or failed probe. Confirm gateway path prefixes, Functions route and tenant allowlist. Check Docker health before changing credentials.
- Timeout or cancelled. Inspect the caller signal and transport deadline. Do not retry non-idempotent operations automatically.
- ESM or missing type errors. Check Node version, SDK declaration resolution and optional peers. Avoid multiple installed copies of GraphQL.

