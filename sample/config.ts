import { ConfigModule, ConfigService } from '@nestjs/config';
import { NhostModule, type ProjectOptions } from '@usex/nestjs-nhost';
import { tracedFetch } from '@usex/nestjs-nhost/telemetry';
import { nhostMetrics } from '@usex/nestjs-nhost/metrics';
import { Registry } from 'prom-client';

/** Start one metrics registry per app, even in the same process. */
export function projects() {
  const registry = new Registry();
  const observe = nhostMetrics(registry);
  const imports = [ConfigModule.forRoot({ ignoreEnvFile: true })];
  const main = NhostModule.forRootAsync({
    imports,
    inject: [ConfigService],
    admin: true,
    useFactory: (config: ConfigService) => {
      const port = (name: string, defaultPort: number) =>
        'http://127.0.0.1:' + config.get(name, defaultPort);
      const options: ProjectOptions = {
        authUrl: config.get('AUTH_URL', port('AUTH_PORT', 14009) + '/v1'),
        graphqlUrl: config.get(
          'GRAPHQL_URL',
          port('GRAPH_PORT', 18089) + '/v1/graphql',
        ),
        functionsUrl: config.get(
          'FUNCTIONS_URL',
          port('FUNCTIONS_PORT', 13009),
        ),
        storageUrl: config.get(
          'STORAGE_URL',
          port('STORAGE_PORT', 15009) + '/v1',
        ),
        jwt: {
          key: Buffer.from(config.getOrThrow<string>('LOCAL_JWT')),
          algorithms: ['HS256'],
        },
        admin: { adminSecret: config.getOrThrow<string>('LOCAL_ADMIN') },
        configure: [
          ({ graphql }) => graphql.pushChainFunction(tracedFetch('graphql')),
        ],
        cookie: '__Host-document',
        timeoutMs: 5000,
        observe,
        correlationId: () => crypto.randomUUID(),
      };
      const secondary = config.get<string>('SECOND_SUBDOMAIN');
      const projects: Record<string, ProjectOptions> = { main: options };
      if (secondary)
        projects.secondary = {
          subdomain: secondary,
          region: config.getOrThrow('SECOND_REGION'),
          jwt: {
            key: new URL(config.getOrThrow<string>('SECOND_JWKS')),
            algorithms: ['RS256'],
            issuer: config.getOrThrow('SECOND_ISSUER'),
          },
        };
      return {
        ...options,
        tenants: {
          projects,
          capacity: 2,
          resolve: (request) => String(request.headers['x-project'] ?? 'main'),
        },
      };
    },
  });
  return { registry, main };
}
