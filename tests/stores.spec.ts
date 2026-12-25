import { it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { NhostTestContainer } from '../lib/testing/index.js';
import {
  postgresSessionStore,
  redisSessionStore,
} from '../lib/session/index.js';
import { postgresOutbox } from '../lib/outbox/index.js';

it.runIf(process.env.NHOST_STORES === '1')(
  'exercises SQL leases, CAS and Redis scripts in disposable containers',
  async () => {
    const file = 'tests/fixtures/stores.yml';
    const stack = await NhostTestContainer.start(file);
    try {
      const exec = (args: string[], input?: string) =>
        execFileSync(
          'docker',
          ['compose', '-p', stack.name, '-f', file, 'exec', '-T', ...args],
          { encoding: 'utf8', input },
        ).trim();
      const sql = (input: string) =>
        exec(
          [
            'sql',
            'psql',
            '-X',
            '-qAt',
            '-v',
            'ON_ERROR_STOP=1',
            '-U',
            'postgres',
          ],
          input,
        );
      sql(readFileSync('docs/schema.sql', 'utf8'));
      // Only local fixtures are interpolated into psql EXECUTE. Drivers bind application values.
      const query = async (statement: string, params: unknown[]) => {
        const values = params
          .map((v) =>
            v == null ? 'NULL' : "'" + String(v).replaceAll("'", "''") + "'",
          )
          .join(',');
        const rows = sql(
          'PREPARE test AS ' + statement + '; EXECUTE test(' + values + ');',
        );
        return {
          rows: rows
            ? rows.split('\n').map((line) => ({ id: line, payload: line }))
            : [],
        };
      };
      const redis = (...args: string[]) =>
        exec(['redis', 'redis-cli', '--raw', ...args]);
      const stores = [
        postgresSessionStore(query),
        redisSessionStore({
          get: async (k) => redis('GET', k) || null,
          eval: async (script, keys, args) =>
            Number(redis('EVAL', script, '1', ...keys, ...args)),
          scan: async function* (prefix) {
            yield* redis('--scan', '--pattern', prefix + '*').split('\n');
          },
        }),
      ];
      for (const store of stores) {
        expect(await store.swap('demo', null, 'start', 60000)).toBe(true);
        expect(await store.swap('demo', null, 'second', 60000)).toBe(false);
        expect(await store.swap('demo', 'stale', 'wrong', 60000)).toBe(false);
        expect(await store.swap('demo', 'start', 'next', 60000)).toBe(true);
        expect(await store.get('demo')).toBe('next');
        const keys = [];
        for await (const k of store.keys('de')) keys.push(k);
        expect(keys).toEqual(['demo']);
        expect(await store.swap('demo', 'next', null, 0)).toBe(true);
        expect(await store.get('demo')).toBe(null);
      }
      const store = postgresOutbox(async (statement, args) => {
        const { rows } = await query(statement, args);
        return {
          rows: rows.map((r) => ({
            id: r.id.split('|')[0]!,
            event: { tenant: 'a', id: 's', name: 'test', payload: {} },
            status: 'pending',
            attempt: 0,
            available: 0,
          })),
        };
      });
      const job = {
        id: 'one',
        event: { tenant: 'a', id: 's', name: 'test', payload: {} },
        status: 'pending' as const,
        available: 1,
        attempt: 0,
      };
      expect(await store.insert(job)).toBe(true);
      expect(await store.insert(job)).toBe(false);
      const lease = randomUUID();
      expect((await store.claim(2, 100, lease))?.id).toBe('one');
      expect(await store.claim(2, 100, randomUUID())).toBeUndefined();
      expect(
        await store.finish({ ...job, status: 'done', lease: randomUUID() }),
      ).toBe(false);
      expect(await store.finish({ ...job, status: 'dead', lease })).toBe(true);
      expect(await store.replay(job.id)).toBe(true);
      expect(await store.replay(job.id)).toBe(false);
    } finally {
      await stack.stop();
    }
  },
  300000,
);
