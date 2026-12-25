import { randomUUID } from 'node:crypto';
import type { NhostClient } from '@nhost/nhost-js';
import type { Delivery } from '../events/nhost-handler-registry.service.js';
/** Build a Hasura insert delivery using non-production fixture data. */
export function eventFixture(delivery: Delivery, table: string) {
  return {
    id: delivery.id,
    trigger: { name: delivery.name },
    table: { schema: 'public', name: table },
    event: {
      op: 'INSERT',
      data: { old: null, new: delivery.payload },
      session_variables: { 'x-hasura-role': 'user' },
    },
    created_at: new Date().toISOString(),
    delivery_info: { current_retry: 0, max_retries: 3 },
  };
}
/** Check permission outcomes with separate request clients. */
export async function permissionMatrix<T>(
  cases: readonly { label: string; client: T; allowed: boolean }[],
  probe: (client: T) => Promise<boolean>,
) {
  for (const row of cases)
    if ((await probe(row.client)) !== row.allowed)
      throw new Error('Permission mismatch: ' + row.label);
}
export async function seedUsers(freshClient: () => NhostClient, count: number) {
  if (!Number.isSafeInteger(count) || count < 1 || count > 100)
    throw new RangeError('Expected 1 to 100 fixtures');
  const users = [];
  for (let i = 0; i < count; i++) {
    const credentials = {
      email: randomUUID() + '@example.com',
      password: randomUUID() + 'Aa1!',
    };
    const client = freshClient();
    const endpoint = new URL(client.auth.baseURL);
    if (!['127.0.0.1', 'localhost', '[::1]'].includes(endpoint.hostname))
      throw new Error('Local Auth only');
    const { body } = await client.auth.signUpEmailPassword(credentials);
    users.push({ ...credentials, session: body.session });
  }
  return users;
}
