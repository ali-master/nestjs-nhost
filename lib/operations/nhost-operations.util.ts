import { performance } from 'node:perf_hooks';
import type { NhostRequest } from '../interfaces/nhost-request.interface.js';
import { check } from '../utils/nhost-error.util.js';
export interface AuditEntry {
  tenant: string;
  subject?: string;
  role?: string;
  operation: string;
  success: boolean;
  milliseconds: number;
}
/** Audit fixed operation names only. Caller controls retention and sink availability. */
export async function audited<T>(
  ctx: NhostRequest,
  operation: string,
  run: () => Promise<T>,
  write: (record: AuditEntry) => Promise<void>,
) {
  check(/^[a-z][a-z0-9_.-]{0,80}$/i.test(operation), 'Invalid audit operation');
  const start = performance.now();
  let success = false;
  try {
    const result = await run();
    success = true;
    return result;
  } finally {
    await write({
      tenant: ctx.tenant,
      subject: ctx.user?.id,
      role: ctx.user?.role,
      operation,
      success,
      milliseconds: performance.now() - start,
    });
  }
}
/** Stable identity input for application-defined limits. Never pass a raw token. */
export function actorKey(scope: NhostRequest) {
  return JSON.stringify([scope.tenant, scope.user?.id ?? null]);
}
