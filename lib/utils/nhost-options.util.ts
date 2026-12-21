import { NHOST_SERVICES } from '../nhost.constants.js';
import type { NhostOptions } from '../interfaces/nhost-module-options.interface.js';
import type { ProjectOptions } from '../interfaces/nhost-project-options.interface.js';
import { check } from './nhost-error.util.js';

/** Check SDK routing before it can silently fall back to local defaults. */
function validateProject(o: ProjectOptions) {
  check(
    (o.subdomain === undefined && o.region === undefined) ||
      (o.region &&
        o.subdomain &&
        [o.region, o.subdomain].every((s) => /^[\w-]+$/.test(s))),
    'Set both subdomain and region or omit both',
  );
  for (const field of NHOST_SERVICES) {
    const value = o[`${field}Url`];
    if (value === undefined) continue;
    const url = URL.parse(value);
    check(
      url &&
        ['https:', 'http:'].includes(url.protocol) &&
        !url.username &&
        !url.password &&
        !url.hash &&
        !url.search,
      'Expected an HTTP(S) service URL without credentials, query or fragment',
    );
  }
  check(
    o.timeoutMs === undefined ||
      (Number.isInteger(o.timeoutMs) &&
        o.timeoutMs >= 0 &&
        o.timeoutMs <= 2147483647),
    'Use a timeout from 0 to 2147483647 ms',
  );
  check(
    !o.admin || o.admin.adminSecret?.trim(),
    'Provide a non-empty admin secret',
  );
  check(!o.client || !o.clientFactory, 'Choose client or clientFactory');
}

/** Validate the root and every allowlisted tenant before allocating clients. */
export function validateOptions(o: NhostOptions) {
  validateProject(o);
  const capacity = o.tenants?.capacity ?? 32;
  check(
    Number.isSafeInteger(capacity) && capacity >= 0,
    'Tenant capacity must be a non-negative integer',
  );
  for (const tenant of Object.values(o.tenants?.projects ?? {})) {
    validateProject(tenant);
    check(
      !tenant.client &&
        !tenant.clientFactory &&
        !tenant.dispose &&
        !tenant.storage,
      'Use named roots for singleton service clients and requestStorage for tenants',
    );
  }
}
