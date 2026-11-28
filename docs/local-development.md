# Local development

Install Docker Compose 2.24.4 or newer with !override support and a supported Node version. Run npm ci in the checkout. The profiles are adapted from [official self-hosting examples](https://github.com/nhost/nhost/tree/main/examples/docker-compose). They use separate Compose project names, networks, database volumes and generated local-only secrets in .local with mode 0600. Bindings use loopback. Keep the matching env file for each persistent database. Never reuse the keys in production.

```bash
npm run local:init
npm run local -- lite
npm run local -- lite stop
npm run local -- dev
npm run local -- test
npm run test:local
npm run test:sample
npm run local -- test stop
npm run local -- dev stop
```

Lite provides Postgres and Hasura with the example tables. Start lite and dev separately because they share default ports. The full profile adds Auth with local email verification disabled, MailHog, MinIO, Storage and the /report function. Test uses the same service versions with independent data. Stop preserves volumes and accounts. Startup waits for health, runs initial SQL on a fresh database and applies missing metadata without replacing service tables. For existing data apply reviewed schema changes with a proper migration before changing permissions.

| Service | Dev | Test | Override |
| --- | --- | --- | --- |
| PostgreSQL | 15439 | 25439 | DB_PORT |
| Hasura /v1/graphql | 18089 | 28089 | GRAPH_PORT |
| Auth /v1 | 14009 | 24009 | AUTH_PORT |
| Storage /v1 | 15009 | 25009 | STORAGE_PORT |
| Functions /report | 13009 | 23009 | FUNCTIONS_PORT |
| MailHog UI | 18029 | 28029 | MAIL_PORT |

Set port overrides in .local/dev.env, .local/lite.env or .local/test.env after local:init. Use 127.0.0.1 and HTTP for these services. All service images are pinned in [full](../compose.yml) and [lite](../compose.lite.yml). The [test overlay](../compose.test.yml) uses its own ports. The development stack deliberately omits public ingress and a dashboard. Disable unrelated port overrides before running tests. Test runs create disposable accounts, receipts, files and documents inside the isolated database.

## Official CLI

In a fresh Nhost project directory with Docker running and [Nhost CLI installed](https://docs.nhost.io/platform/cli/local-development), authenticate as required by the [CLI reference](https://docs.nhost.io/reference/cli/commands).

```bash
nhost init
nhost up
```

Use the URLs printed by the CLI. Keep this workflow separate from the Compose fixtures. The commands have been checked against documentation. The CLI itself was unavailable during local validation.

