---
name: nestjs-nhost-testing
description: "Test NestJS Nhost providers, authenticated requests and SDK transport without live credentials. Use when working on testing with @usex/nestjs-nhost and the 4.x JavaScript SDK."
license: MIT
---

# NestJS Nhost Testing

Use the testing entry point for unit tests. Queue real response shapes and assert the resulting SDK calls. Create separate fixtures per test case. Use the installed test runner and close Nest contexts after each case.

```ts
import { Test } from '@nestjs/testing'
import { NhostRegistry } from '@usex/nestjs-nhost'
import { NhostMockClient, NhostTestingModule } from '@usex/nestjs-nhost/testing'
export async function check() {
  const mock = new NhostMockClient()
  const app = await Test.createTestingModule({ imports: [NhostTestingModule.forRoot(mock)] }).compile()
  try {
    const req = mock.request(await mock.session('reader'))
    const ctx = await app.get(NhostRegistry).get().request(req)
    if (ctx.user?.id !== 'reader') throw Error('Unexpected identity')
  } finally { await app.close() }
}
```

## Security and pitfalls

Mock keys are ephemeral. Never supply production secrets. Use absolute Unix seconds for mock expiration. Mocks cannot prove Hasura policy behavior.

## Verify

Run the compiled test offline, then use an isolated local stack to verify persisted permissions. Keep Cloud opt-in.
