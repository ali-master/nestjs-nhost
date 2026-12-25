import { print, Kind, type DocumentNode } from 'graphql';
import { queryCost } from '../codegen/nhost-codegen.util.js';
import { cacheKey } from '../cache/nhost-cache.util.js';
import type { NhostRequest } from '../interfaces/nhost-request.interface.js';
import { check } from '../utils/nhost-error.util.js';
import type { GraphQLResponse } from '@nhost/nhost-js/graphql';

export type TypedOperation<R, V> = DocumentNode & {
  __apiType?: (variables: V) => R;
};
export interface QueryCache {
  namespace: string;
  ttlMs: number;
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown, ttlMs: number): Promise<void>;
}
/** Create once per verified request. Mutations never enter cache or deduplication. */
export class NhostQueryService {
  private pending = new Map<string, Promise<unknown>>();
  constructor(
    private readonly request: NhostRequest,
    private readonly max = 500,
  ) {}
  async query<R, V>(
    doc: TypedOperation<R, V>,
    variables: V,
    cache?: QueryCache,
  ): Promise<GraphQLResponse<R>> {
    const operations = doc.definitions.filter(
      (d) => d.kind === Kind.OPERATION_DEFINITION,
    );
    check(
      operations.length === 1 && operations[0]?.operation === 'query',
      'Expected one query',
    );
    queryCost(doc, this.max);
    const key = cacheKey(cache?.namespace ?? 'local', this.request, [
      print(doc),
      variables,
    ]);
    const run = async () => {
      if (cache) {
        check(
          Number.isSafeInteger(cache.ttlMs) && cache.ttlMs > 0,
          'Invalid cache TTL',
        );
        const hit = await cache.get(key);
        if (hit != null) return hit;
      }
      const { body } = await this.request.client.graphql.request<R, V>(
        doc,
        variables,
      );
      if (cache && !body.errors?.length)
        await cache.set(key, structuredClone(body), cache.ttlMs);
      return body;
    };
    let p = this.pending.get(key);
    if (!p) {
      p = run().finally(() => this.pending.delete(key));
      this.pending.set(key, p);
    }
    return structuredClone(await p) as GraphQLResponse<R>;
  }
  async mutate<R, V>(doc: TypedOperation<R, V>, variables: V) {
    const ops = doc.definitions.filter(
      (d) => d.kind === Kind.OPERATION_DEFINITION,
    );
    check(
      ops.length === 1 && ops[0]?.operation === 'mutation',
      'Expected one mutation',
    );
    queryCost(doc, this.max);
    return (await this.request.client.graphql.request<R, V>(doc, variables))
      .body;
  }
}
