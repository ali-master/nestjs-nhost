import type { Job, OutboxStore } from './nhost-outbox.service.js';
/** The caller supplies its pool or transaction. SKIP LOCKED allows concurrent workers. */
export function postgresOutbox(
  query: (sql: string, args: unknown[]) => Promise<{ rows: Job[] }>,
): OutboxStore {
  const changed = async (sql: string, args: unknown[]) =>
    (await query(sql, args)).rows.length === 1;
  return {
    insert: (job) =>
      changed(
        'INSERT INTO nhost_outbox(id,event,available) VALUES ($1,$2::jsonb,$3) ON CONFLICT DO NOTHING RETURNING id',
        [job.id, JSON.stringify(job.event), job.available],
      ),
    async claim(now, until, lease) {
      return (
        await query(
          `UPDATE nhost_outbox SET lease=$3,status='running',attempt=attempt+1,available=$2
 WHERE id=(SELECT id FROM nhost_outbox WHERE status IN ('pending','running') AND available<=$1 ORDER BY available,id LIMIT 1 FOR UPDATE SKIP LOCKED)
 RETURNING *`,
          [now, until, lease],
        )
      ).rows[0];
    },
    finish: (job) =>
      changed(
        "UPDATE nhost_outbox SET status=$3,available=$4,lease=NULL WHERE id=$1 AND lease=$2 AND status='running' RETURNING id",
        [job.id, job.lease, job.status, job.available],
      ),
    replay: (id) =>
      changed(
        "UPDATE nhost_outbox SET status='pending',attempt=0,available=0 WHERE id=$1 AND status='dead' RETURNING id",
        [id],
      ),
  };
}
