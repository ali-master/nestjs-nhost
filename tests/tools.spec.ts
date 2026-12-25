import { it, expect, vi } from 'vitest';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runCli } from '../lib/cli/index.js';
import { generateAction } from '../lib/codegen/index.js';
import { dashboard, validateProject } from '../lib/operations/index.js';
import {
  NhostMockClient,
  NhostTestContainer,
  seedUsers,
} from '../lib/testing/index.js';
import { NhostConnection, NhostRegistry } from '../lib/index.js';
const sdl =
  'type Query { hi(name:String!):String! } type Mutation {create(input:Input!, note:String):Item!} enum Status { READY DONE } input Input { names: [String!]! sub: Input } type Item { id:ID! status: Status! }';
it('writes scaffolds without overwriting existing files, generates typed actions and reports drift', async () => {
  const cwd = await mkdtemp(join(tmpdir(), 'nhost-cli-'));
  const cli = (...args: string[]) => runCli(args, cwd);
  try {
    expect(await cli()).toMatchObject({ failed: false });
    expect(await cli('typo')).toMatchObject({ failed: true });
    await cli('init');
    await expect(cli('init')).rejects.toThrow();
    expect(await cli('validate')).toMatchObject({
      projects: [{ name: 'default' }],
    });
    expect(await cli('graph')).toMatchObject({
      edges: expect.arrayContaining([['default', 'storage']]),
    });
    for (const kind of ['action', 'webhook', 'policy', 'guard'])
      expect(await cli('generate', kind)).toMatchObject({
        created: 'nhost-' + kind + '.ts',
      });
    await expect(cli('generate', 'constructor')).rejects.toThrow();
    await writeFile(join(cwd, 'new.graphql'), sdl);
    await writeFile(join(cwd, 'old.graphql'), 'type Query { removed:Boolean }');
    await writeFile(
      join(cwd, 'query.graphql'),
      'query Hi($name:String!){hi(name:$name)}',
    );
    await cli('codegen', 'new.graphql', 'query.graphql', 'out.ts');
    expect(await readFile(join(cwd, 'out.ts'), 'utf8')).toContain('HiDocument');
    expect(await cli('drift', 'old.graphql', 'new.graphql')).toMatchObject({
      failed: true,
    });
    await rm(join(cwd, 'nhost-action.ts'));
    await cli('generate', 'action', 'new.graphql', 'create');
    const result = await readFile(join(cwd, 'nhost-action.ts'), 'utf8');
    expect(result).toContain("NhostAction('create')");
    expect(result).toContain('names: Array<string>');
    expect(() => generateAction(sdl, 'wrong')).toThrow('Unknown');
    expect(generateAction(sdl, 'hi')).toContain('ActionOutput = string');
    await writeFile(
      join(cwd, 'bad.json'),
      JSON.stringify({ projects: [{}, {}] }),
    );
    await expect(cli('inspect', 'bad.json')).rejects.toThrow();
    const fetcher = vi.fn(async () =>
      Response.json({
        data: { __typename: 'query_root' },
        keys: [{ kty: 'RSA', alg: 'RS256' }],
      }),
    );
    vi.stubGlobal('fetch', fetcher);
    await writeFile(
      join(cwd, 'check.json'),
      JSON.stringify({
        production: true,
        projects: [
          {
            subdomain: 'test',
            region: 'local',
            timeoutMs: 1000,
            jwt: { algorithms: ['RS256'], key: 'https://test.example/jwks' },
          },
        ],
      }),
    );
    expect(await cli('doctor', 'check.json')).toMatchObject({
      sdk: expect.stringMatching(/^4/),
      jwks: ['up'],
    });
    await cli('dashboard');
    expect(await readFile(join(cwd, 'nhost-report.html'), 'utf8')).toContain(
      'Nhost project health',
    );
    fetcher.mockRejectedValue(Error('secret'));
    expect(await cli('doctor', 'check.json')).toMatchObject({
      failed: true,
      jwks: ['down'],
    });
    expect(await cli('doctor')).toMatchObject({
      failed: true,
      jwks: ['skipped'],
    });
    expect(() => validateProject({}, true)).toThrow();
  } finally {
    vi.unstubAllGlobals();
    await rm(cwd, { recursive: true, force: true });
  }
});
it('reports service health without secrets and provisions local test users only', async () => {
  const mock = new NhostMockClient();
  const registry = new NhostRegistry();
  const local = await NhostConnection.connect('root', { client: mock.client });
  registry.add(local);
  mock.reply({}).reply({ data: {} }).reply({}).reply({});
  const report = await dashboard(registry, '/health');
  expect(report[0]!.services).toHaveLength(4);
  expect(JSON.stringify(report)).not.toContain('token');
  await expect(seedUsers(() => mock.client, 0)).rejects.toThrow();
  const external = await NhostConnection.connect('prod', {
    authUrl: 'https://app.example/v1',
  });
  await expect(seedUsers(() => external.client, 1)).rejects.toThrow('Local');
  const connection = await NhostConnection.connect('fixture', {
    authUrl: 'http://localhost:3000/v1',
    fetch: async () => Response.json({}),
  });
  expect(await seedUsers(() => connection.client, 1)).toHaveLength(1);
});
it('isolates compose projects, validates port lookups and cleans up on failure', async () => {
  const run = vi.fn(async (_args: string[]) => '127.0.0.1:41234');
  const s = await NhostTestContainer.start('compose.yml', run);
  expect(await s.port('auth', 4000)).toEqual(41234);
  await expect(s.port('--bad', 1)).rejects.toThrow();
  run.mockResolvedValueOnce('none');
  await expect(s.port('auth', 4000)).rejects.toThrow();
  await s.stop();
  await s.stop();
  expect(run.mock.calls.at(-1)![0]).toContain(s.name);
  run.mockRejectedValueOnce(Error('failed'));
  await expect(NhostTestContainer.start('compose.yml', run)).rejects.toThrow(
    'failed',
  );
  expect(run.mock.calls.at(-1)![0]).toContain('down');
});
it('escapes operator display names in the offline dashboard', async () => {
  const { renderDashboard } = await import('../lib/operations/index.js');
  const report = renderDashboard(
    [{ name: '<script>alert(1)</script>', services: [] }],
    { projects: [], controllers: [], events: [], providers: [] },
  );
  expect(report).toContain('&lt;script&gt;');
  expect(report).not.toContain('<script>');
});
