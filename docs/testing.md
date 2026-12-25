# Testing and troubleshooting

```ts
import { Test } from '@nestjs/testing';
import { NhostRegistry } from '@usex/nestjs-nhost';
import {
  NhostMockClient,
  NhostTestingModule,
} from '@usex/nestjs-nhost/testing';
export async function fixture() {
  const mock = new NhostMockClient();
  const app = await Test.createTestingModule({
    imports: [NhostTestingModule.forRoot(mock, 'primary')],
  }).compile();
  try {
    const c = app.get(NhostRegistry).get('primary');
    const user = await mock.session('owner', 2100000000, ['user'], {
      verified: true,
    });
    const ctx = await c.request(mock.request(user));
    mock.reply({ data: { documents: [] } });
    await ctx.client.graphql.request({ query: '{ documents { title } }' });
    if (mock.calls.length !== 1) throw Error('Unexpected request count');
  } finally {
    await app.close();
  }
}
```

`mock.provider(name)` supplies a Nest value provider. For existing TestingModules call overrideProvider(getNhostToken(name)).useValue(mock.client). The queue accepts raw Responses or JSON plus status. Queue `{processedFiles:[]}` with 201 for uploads and an application JSON object for Functions. Test deterministic expiration with mock.session('reader', 1). Keys are per fixture. No framework-specific mocking API is required.

| Command                 | Evidence                                                                              |
| ----------------------- | ------------------------------------------------------------------------------------- |
| npm run typecheck       | Strict library, tests and sample                                                      |
| npm run coverage        | Offline unit and loopback integration with all lib files included                     |
| npm run test:local      | Real [test stack](local-development.md), creates test records                         |
| npm run test:sample     | Both HTTP adapters and GraphQL servers, login, owner-only data and receipts           |
| npm run test:cloud      | Opt-in read-only Cloud health and GraphQL probe. Set NHOST_SUBDOMAIN and NHOST_REGION |
| npm run test:schematics | Repeat generation, preserve edits and compile                                         |
| npm run test:docs       | Compile every TypeScript fence and verify local links                                 |
| npm run test:skills     | Install in a disposable project via official CLI                                      |
| npm run test:pack       | Build and test the npm tarball in external consumers                                  |

## Troubleshooting

- Missing Nest provider. Ensure the root is visible and the decorator has the right name. Async admin registration requires the outer admin flag.
- 401. Check Bearer syntax, signature, exp, subject and project issuer. Expired and invalid sessions require reauthentication or explicit rotation.
- 403. Verify role membership, custom claims and Hasura table permissions. A valid user can still be denied a row.
- GraphQL returned 200 with errors. Catch FetchError, validate partial data and return a sanitized application error.
- 404 or failed probe. Confirm gateway path prefixes, Functions route and tenant allowlist. Check Docker health before changing credentials.
- Timeout or cancelled. Inspect the caller signal and transport deadline. Do not retry non-idempotent operations automatically.
- ESM or missing type errors. Check Node version, SDK declaration resolution and optional peers. Avoid multiple installed copies of GraphQL.

## Isolated test fixtures

Run `npm run test:stores` to create disposable PostgreSQL and Redis containers and exercise session CAS, lease fencing and replay. Docker Compose with health checks must be available. The project name is unique per run. Use the existing `npm run local -- test` profile for Nhost Auth, GraphQL, Storage and Functions. Run `npm run test:local` and `npm run test:sample` against that profile. Set `NHOST_SUBDOMAIN` and `NHOST_REGION` only for an authorized Cloud fixture and run `npm run test:cloud` for read-only connectivity.

```ts
import {
  NhostMockClient,
  eventFixture,
  permissionMatrix,
} from '@usex/nestjs-nhost/testing';
import { NhostConnection } from '@usex/nestjs-nhost';

export async function testInputs() {
  const mock = new NhostMockClient();
  const auth = await NhostConnection.connect('root', { jwt: mock.jwt });
  const user = await mock.session('me');
  const admin = await mock.session('operator', undefined, ['admin']);
  await permissionMatrix(
    [
      { label: 'member', client: mock.request(user), allowed: false },
      { label: 'operator', client: mock.request(admin), allowed: true },
    ],
    async (request) => (await auth.request(request)).user?.role === 'admin',
  );
  mock.reply({ data: { books: [] } });
  const books = await mock.client.graphql.request({
    query: '{ books { title } }',
  });
  const webhook = eventFixture(
    { name: 'created', tenant: 'root', id: '1', payload: { id: 'b1' } },
    'books',
  );
  return { books, webhook };
}
```

For a dedicated integration suite, pass your own trusted Compose file. Use health checks, ephemeral loopback ports and project-scoped volumes. Avoid externally named resources or shared databases. The helper runs Compose down with volumes on its own project. Use a fresh client per signup in a disposable local Auth service configured to accept test users.

```ts
import { NhostTestContainer, seedUsers } from '@usex/nestjs-nhost/testing';
import { createNhostClient } from '@nhost/nhost-js';

export async function suite() {
  const stack = await NhostTestContainer.start('compose.integration.yml');
  try {
    const port = await stack.port('auth', 4000);
    const users = await seedUsers(
      () =>
        createNhostClient({
          authUrl: 'http://127.0.0.1:' + port + '/v1',
        }),
      2,
    );
    if (users.length !== 2) throw Error('Fixture setup failed');
  } finally {
    await stack.stop();
  }
}
```

## Request benchmark

Run `npm run benchmark` on an idle machine to measure local verification, request reuse and identity-scoped key generation. The script warms up, verifies 3,200 requests in batches of 32 and checks isolation. Compare repeated runs on the same runtime and hardware. Results exclude network, Hasura and storage time.
