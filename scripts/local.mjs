import './init.mjs';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { setTimeout as delay } from 'node:timers/promises';

const [profile = 'dev', command = 'up'] = process.argv.slice(2);
if (
  !['dev', 'test', 'lite'].includes(profile) ||
  !['up', 'stop'].includes(command)
)
  throw Error('Use dev, test or lite and up or stop');
const envFile = '.local/' + profile + '.env';
const env = parseEnv(readFileSync(envFile, 'utf8'));
const args = [
  'compose',
  '--env-file',
  envFile,
  '-f',
  profile === 'lite' ? 'compose.lite.yml' : 'compose.yml',
];
if (profile === 'test') args.push('-f', 'compose.test.yml');
execFileSync(
  'docker',
  [
    ...args,
    ...(command === 'up'
      ? ['up', '-d', '--wait', '--wait-timeout', '210']
      : ['stop']),
  ],
  {
    stdio: 'inherit',
    env: {
      ...process.env,
      ...env,
      COMPOSE_PROJECT_NAME: 'nest-nhost-' + profile,
    },
  },
);
if (command === 'stop') process.exit(0);
const port = (key, base) =>
  Number(
    process.env[key] ?? env[key] ?? base + (profile === 'test' ? 10000 : 0),
  );
if (profile !== 'lite') {
  for (const url of [
    port('STORAGE_PORT', 15009) + '/v1/version',
    port('FUNCTIONS_PORT', 13009) + '/report',
  ]) {
    for (let i = 0; ; i++) {
      const result = await fetch('http://127.0.0.1:' + url, {
        signal: AbortSignal.timeout(2000),
      }).catch(() => null);
      if (result?.ok) break;
      if (i === 59) throw Error('Service failed readiness check on ' + url);
      await delay(1000);
    }
  }
}
/** Add missing local metadata without replacing the schemas installed by Auth and Storage. */
async function metadata(type, args) {
  const result = await fetch(
    'http://127.0.0.1:' + port('GRAPH_PORT', 18089) + '/v1/metadata',
    {
      method: 'POST',
      headers: {
        'x-hasura-admin-secret': env.LOCAL_ADMIN,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ type, args }),
    },
  );
  if (!result.ok)
    throw Error('Metadata failed for ' + type + ' (' + result.status + ')');
  return result.json();
}
const existing = (await metadata('export_metadata', {})).sources.find(
  (s) => s.name === 'default',
).tables;
const docs = { schema: 'public', name: 'documents' },
  files = { schema: 'storage', name: 'files' };
const lookup = (table) =>
  existing.find(
    (x) => x.table.schema === table.schema && x.table.name === table.name,
  );
if (!lookup(docs))
  await metadata('pg_track_table', { source: 'default', table: docs });
const deliveries = { schema: 'public', name: 'deliveries' };
if (!lookup(deliveries))
  await metadata('pg_track_table', { source: 'default', table: deliveries });
const owner = { _eq: 'X-Hasura-User-Id' };
const operations = [
  [docs, 'select', { columns: '*', filter: { owner_id: owner } }],
  [
    docs,
    'insert',
    {
      columns: ['title'],
      check: { owner_id: owner },
      set: { owner_id: 'X-Hasura-User-Id' },
    },
  ],
];
if (profile !== 'lite')
  operations.push(
    [files, 'select', { columns: '*', filter: { uploaded_by_user_id: owner } }],
    [
      files,
      'insert',
      {
        columns: '*',
        check: { bucket_id: { _eq: 'default' } },
        set: { uploaded_by_user_id: 'X-Hasura-User-Id' },
      },
    ],
    [files, 'delete', { filter: { uploaded_by_user_id: owner } }],
  );
for (const [table, action, permission] of operations) {
  if (!lookup(table)?.[action + '_permissions']?.some((p) => p.role === 'user'))
    await metadata('pg_create_' + action + '_permission', {
      source: 'default',
      table,
      role: 'user',
      permission,
    });
}
console.log('Ready', profile);
