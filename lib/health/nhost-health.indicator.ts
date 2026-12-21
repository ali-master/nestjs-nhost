import { Inject, Injectable } from '@nestjs/common';
import { HealthIndicatorService } from '@nestjs/terminus';

import { NhostRegistry } from '../services/nhost-registry.service.js';
import { check, nhostError } from '../utils/nhost-error.util.js';
import type { Service } from '../interfaces/nhost-project-options.interface.js';

/** Read-only readiness probes using the configured service client. */
@Injectable()
export class NhostHealthIndicator {
  /** Requires TerminusModule and a registered project. */
  constructor(
    @Inject(HealthIndicatorService)
    private readonly health: HealthIndicatorService,
    @Inject(NhostRegistry) private readonly registry: NhostRegistry,
  ) {}
  /** Functions must expose the requested idempotent GET route. */
  async probe(
    service: Service,
    name = 'default',
    timeout = 2000,
    path = '/health',
  ) {
    check(
      Number.isInteger(timeout) && timeout > 0,
      'Specify a positive probe deadline',
    );
    const indicator = this.health.check(name + '.' + service);
    const started = Date.now();
    try {
      const client = this.registry.get(name).client;
      const options = { signal: AbortSignal.timeout(timeout) };
      const response = await {
        auth: () => client.auth.healthCheckGet(options),
        storage: () => client.storage.getVersion(options),
        graphql: () =>
          client.graphql.request(
            { query: 'query Readiness { __typename }' },
            options,
          ),
        functions: () =>
          client.functions.fetch(path, { ...options, method: 'GET' }),
      }[service]();
      const details = {
        milliseconds: Date.now() - started,
        statusCode: response.status,
      };
      return response.status >= 200 && response.status < 300
        ? indicator.up(details)
        : indicator.down(details);
    } catch (e) {
      return indicator.down({
        code: nhostError(e, service).code,
        milliseconds: Date.now() - started,
      });
    }
  }
}
