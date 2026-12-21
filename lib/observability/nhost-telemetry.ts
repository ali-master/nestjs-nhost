import {
  context,
  propagation,
  SpanKind,
  SpanStatusCode,
  trace,
  type Tracer,
} from '@opentelemetry/api';
import type { ChainFunction, FetchFunction } from '@nhost/nhost-js/fetch';

import type { Service } from '../interfaces/nhost-project-options.interface.js';

/** Trace the terminal fetch call and propagate W3C context without recording URLs or credentials. */
export function tracedFetch(
  service: Service,
  tracer: Tracer = trace.getTracer('@usex/nestjs-nhost'),
): ChainFunction {
  return (next: FetchFunction) => (url, init) =>
    tracer.startActiveSpan(
      'nhost.' + service,
      { kind: SpanKind.CLIENT },
      async (span) => {
        try {
          const carrier: Record<string, string> = {};
          propagation.inject(context.active(), carrier);
          const headers = new Headers(init?.headers);
          for (const [name, value] of Object.entries(carrier))
            headers.set(name, value);
          const response = await next(url, { ...init, headers });
          span.setAttribute('http.response.status_code', response.status);
          if (!response.ok) span.setStatus({ code: SpanStatusCode.ERROR });
          return response;
        } catch (e) {
          span.setStatus({ code: SpanStatusCode.ERROR });
          throw e;
        } finally {
          span.end();
        }
      },
    );
}
