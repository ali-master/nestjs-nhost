import type { SessionStore } from './session-store.interface.js';

/** Supply the application's own client, e.g. pool.query.bind(pool). */
export function postgresSessionStore(
  query: (
    sql: string,
    args: unknown[],
  ) => Promise<{ rows: { id: string; payload: string }[] }>,
): SessionStore {
  return {
    async get(key) {
      return (
        (
          await query(
            'SELECT payload FROM nhost_sessions WHERE id=$1 AND expires_at>now()',
            [key],
          )
        ).rows[0]?.payload ?? null
      );
    },
    async swap(key, expected, value, ttl) {
      const result =
        value === null
          ? await query(
              'DELETE FROM nhost_sessions WHERE id=$1 AND payload=$2 RETURNING id',
              [key, expected],
            )
          : expected === null
            ? await query(
                `INSERT INTO nhost_sessions(id,payload,expires_at) VALUES($1,$2,now()+$3::bigint*interval '1 millisecond')
 ON CONFLICT(id) DO UPDATE SET payload=excluded.payload,expires_at=excluded.expires_at
 WHERE nhost_sessions.expires_at<=now() RETURNING id`,
                [key, value, ttl],
              )
            : await query(
                `UPDATE nhost_sessions SET payload=$2,expires_at=now()+$3::bigint*interval '1 millisecond' WHERE id=$1 AND payload=$4 AND expires_at>now() RETURNING id`,
                [key, value, ttl, expected],
              );
      return result.rows.length === 1;
    },
    async *keys(prefix) {
      let last = '';
      for (;;) {
        const { rows } = await query(
          'SELECT id FROM nhost_sessions WHERE starts_with(id,$1) AND id>$2 AND expires_at>now() ORDER BY id LIMIT 100',
          [prefix, last],
        );
        for (const row of rows) {
          last = row.id;
          yield last;
        }
        if (rows.length < 100) return;
      }
    },
  };
}

export interface RedisCommands {
  get(key: string): Promise<string | null>;
  eval(script: string, keys: string[], args: string[]): Promise<unknown>;
  scan(prefix: string): AsyncIterable<string>;
}
/** Adapt Redis GET, SCAN and a single-key EVAL without depending on a driver. */
export function redisSessionStore(redis: RedisCommands): SessionStore {
  return {
    get: (key) => redis.get(key),
    keys: (prefix) => redis.scan(prefix),
    async swap(key, expected, value, ttl) {
      return (
        (await redis.eval(
          `local current=redis.call('GET',KEYS[1]) or ''
 if current~=ARGV[1] then return 0 end
 if ARGV[2]=='' then redis.call('DEL',KEYS[1]) else redis.call('PSETEX',KEYS[1],ARGV[3],ARGV[2]) end
 return 1`,
          [key],
          [expected ?? '', value ?? '', String(ttl)],
        )) === 1
      );
    },
  };
}
