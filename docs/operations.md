# Health, observability and performance

Use liveness to confirm the process responds. For readiness include only dependencies that the instance needs for accepting traffic. Register TerminusModule and NhostHealthIndicator alongside the root. The [example controller](../sample/documents.ts) returns individual diagnostics. Use Terminus HealthCheckService to aggregate them and return an unhealthy HTTP status for load balancers.

```ts
import { Controller, Get } from '@nestjs/common'
import { HealthCheck, HealthCheckService } from '@nestjs/terminus'
import { NhostHealthIndicator } from '@usex/nestjs-nhost/health'
@Controller('health')
export class Checks {
  constructor(private readonly service: HealthCheckService, private readonly nhost: NhostHealthIndicator) {}
  @Get() @HealthCheck()
  ready() {
    return this.service.check([
      () => this.nhost.probe('auth', 'default', 1500),
      () => this.nhost.probe('graphql'),
      () => this.nhost.probe('storage'),
      () => this.nhost.probe('functions', 'default', 1500, '/report'),
    ])
  }
}
```

Auth reads healthz, GraphQL requests __typename, Storage reads version, and Functions performs a GET to an application-defined safe endpoint, default /health. No writes or admin credentials are needed. A private graph can block anonymous probes. Check readiness with a minimally authorized service identity. Probe timeout defaults to 2 seconds.

```ts
import { Logger } from '@nestjs/common'
import { Registry } from 'prom-client'
import { NhostModule } from '@usex/nestjs-nhost'
import { nhostMetrics } from '@usex/nestjs-nhost/metrics'
import { tracedFetch } from '@usex/nestjs-nhost/telemetry'
export const registry = new Registry()
export const instrumented = NhostModule.forRoot({
  observe: nhostMetrics(registry),
  correlationId: () => crypto.randomUUID(),
  logger: new Logger('Upstream'),
  configure: [({ graphql }) => graphql.pushChainFunction(tracedFetch('graphql'))],
})
```

Register a tracer provider and propagator before boot. Keep baggage free of sensitive data. Create metrics once for each Prometheus registry and expose registry.metrics() on a protected endpoint. Events carry service, milliseconds to headers, HTTP status or zero on transport errors, and optional requestId. Only service is a metric label. HTTP 200 GraphQL field errors require application-level counting. Keep observers synchronous, cheap and nonthrowing. Avoid recording SDK options, headers or query bodies.

Bound tenant caches and multipart buffering. Put deadlines on upstream calls, cancel on disconnect, page large queries and keep SDK clients out of long-lived job payloads. Stop subscription clients on termination and enable Nest shutdown hooks.

