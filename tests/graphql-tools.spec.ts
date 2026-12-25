import { it, expect, vi } from 'vitest';
import { parse } from 'graphql';
import { NhostMockClient } from '../lib/testing/index.js';
import {
  NhostQueryService,
  NhostMetadataService,
  bindSubscriptions,
  OnNhostSubscription,
  type NhostSubscriptions,
} from '../lib/graphql/index.js';
import {
  schemaDrift,
  generateOperations,
  queryCost,
} from '../lib/codegen/index.js';
import { batchLoader, cacheKey } from '../lib/cache/index.js';
import { NhostConnection } from '../lib/index.js';
import { setImmediate as tick } from 'node:timers/promises';

const schema = `enum Status { DRAFT LIVE }
 scalar uuid
 input Filter { nested: Filter ids:[ID!]! active:Boolean! = true }
 interface Node {id:ID!}
 type Person implements Node { id:ID! status: Status! name:String tags:[String] uuid:uuid}
 type Thing implements Node {id:ID!}
 type Query { nodes(filter:Filter,limit:Int!):[Node!]! get:Person }`;
const operation = `query Lookup($filter:Filter,$limit:Int!,$include:Boolean!=true){
 nodes(filter:$filter,limit:$limit){ __typename ...ID ...on Person {alias:name status tags uuid} ... on Thing @include(if:$include){id} }
 get {name @skip(if:$include) ... { status }}
} fragment ID on Node {id}
query More{get{id}}`;
it('generates typed selections, validates schema changes and bounds fragment expansion', () => {
  const text = generateOperations(schema, operation);
  for (const s of [
    'LookupDocument',
    'DRAFT',
    'LIVE',
    'MoreDocument',
    'limit: number',
    'name?: string | null',
    'Input_Filter',
    'unknown',
    'Partial<',
    'alias:',
    'Array<',
  ])
    expect(text).toContain(s);
  expect(() => generateOperations(schema, 'query Bad { missing }')).toThrow(
    'missing',
  );
  expect(() => generateOperations(schema, '{ get {id} }')).toThrow();
  expect(() => queryCost(parse('query Foo { ...No }'))).toThrow();
  expect(() => queryCost(parse(operation), 2)).toThrow('complexity');
  expect(queryCost(parse(operation))).toBeGreaterThan(7);
  expect(
    schemaDrift(schema, schema.replace('get:Person', 'other:String')).breaking
      .length,
  ).toBeGreaterThan(0);
});
it('batches keys once per request and recovers after a failed batch', async () => {
  const batch = vi.fn(async (keys: readonly string[]) =>
    keys.map((k) => k.toUpperCase()),
  );
  const load = batchLoader(batch);
  expect(await Promise.all([load('a'), load('b'), load('a')])).toEqual([
    'A',
    'B',
    'A',
  ]);
  expect(batch).toHaveBeenCalledTimes(1);
  batch.mockResolvedValueOnce([]);
  await expect(load('c')).rejects.toThrow();
  expect(await load('c')).toBe('C');
});
it('isolates cached query results, coalesces in-flight requests and never retries a mutation', async () => {
  const mock = new NhostMockClient();
  const root = await NhostConnection.connect('root', { jwt: mock.jwt });
  const ctx = await root.request(mock.request(await mock.session('me')));
  const q = new NhostQueryService({ ...ctx, client: mock.client });
  const doc = parse('query User { name }');
  const val = { data: { name: 'me' } };
  const map = new Map<string, unknown>();
  const cache = {
    namespace: 'app',
    ttlMs: 1000,
    get: async (k: string) => map.get(k),
    set: async (k: string, v: unknown) => {
      map.set(k, v);
    },
  };
  mock.reply(val);
  const read = () => q.query(doc, {}, cache);
  expect(await Promise.all([read(), read(), read()])).toEqual([val, val, val]);
  expect(await read()).toEqual(val);
  expect(mock.calls).toHaveLength(1);
  expect(cacheKey('app', ctx, {})).not.toBe(
    cacheKey('app', { ...ctx, tenant: 'two' }, {}),
  );
  expect(() =>
    cacheKey('app', { ...ctx, accessToken: undefined }, {}),
  ).toThrow();
  await expect(q.query(doc, {}, { ...cache, ttlMs: 0 })).rejects.toThrow();
  await expect(q.mutate(doc, {})).rejects.toThrow();
  const mutation = parse('mutation Rename { rename }');
  await expect(q.query(mutation, {})).rejects.toThrow();
  mock.reply(val).reply(val);
  await q.mutate(mutation, {});
  await q.query(doc, {});
  expect(mock.calls).toHaveLength(3);
});
it('requires a metadata version and blocks inconsistent replacements', async () => {
  const commands = vi.fn(async (_operation: unknown) => true);
  const metadata = new NhostMetadataService(commands);
  await metadata.export();
  await metadata.check();
  expect(() => metadata.replace({}, 0)).toThrow();
  await metadata.replace({}, 5);
  expect(commands).toHaveBeenLastCalledWith({
    type: 'replace_metadata',
    args: { allow_inconsistent_metadata: false, metadata: {} },
    resource_version: 5,
  });
});
it('routes subscription messages, errors and disposal per owner', async () => {
  const error = vi.fn(),
    stop = vi.fn(),
    value = vi.fn();
  class Handler {
    @OnNhostSubscription({ query: 'subscription { tick }' })
    event(v: unknown) {
      value(v);
      throw Error('rejected');
    }
    skip() {}
  }
  const subscribe = vi.fn(
    (
      _payload: unknown,
      sink: { next: (data: unknown) => void; complete: () => void },
    ) => {
      sink.next({ data: { tick: 1 } });
      sink.complete();
      return stop;
    },
  );
  const owner = { client: { subscribe } } as unknown as NhostSubscriptions;
  const close = bindSubscriptions(owner, new Handler(), error);
  await tick();
  expect(value).toHaveBeenCalledWith({ data: { tick: 1 } });
  expect(error).toHaveBeenCalledTimes(1);
  close();
  close();
  expect(stop).toHaveBeenCalledTimes(1);
  subscribe.mockImplementationOnce(() => {
    throw Error('offline');
  });
  expect(() => bindSubscriptions(owner, new Handler(), error)).toThrow(
    'offline',
  );
});
it('inspects direct Hasura permissions by role', async () => {
  const { tablePermissions } = await import('../lib/graphql/index.js');
  expect(
    tablePermissions(
      {
        sources: [
          {
            name: 'main',
            tables: [
              {
                table: 'posts',
                select_permissions: [
                  { role: 'editor', permission: { columns: ['id'] } },
                  { role: 'guest', permission: { columns: [] } },
                ],
              },
            ],
          },
        ],
      },
      'editor',
    ),
  ).toEqual([
    {
      source: 'main',
      table: 'posts',
      operation: 'select',
      permission: { columns: ['id'] },
    },
  ]);
});
