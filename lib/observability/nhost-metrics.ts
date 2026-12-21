import { Counter, Histogram, type Registry } from 'prom-client';

import type { Measurement } from '../interfaces/nhost-project-options.interface.js';

/** Register once per application registry. User-controlled inputs are never labels. */
export function nhostMetrics(registry: Registry) {
  const errors = new Counter({
    name: 'nhost_http_errors_total',
    help: 'Transport and HTTP failures',
    labelNames: ['service'],
    registers: [registry],
  });
  const latency = new Histogram({
    name: 'nhost_http_seconds',
    help: 'Time to response headers',
    labelNames: ['service'],
    registers: [registry],
  });
  return ({ service, milliseconds, status }: Measurement) => {
    latency.observe({ service }, milliseconds / 1000);
    if (!status || status >= 400) errors.inc({ service });
  };
}
