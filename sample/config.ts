import { NhostModule, type ProjectOptions } from '@usex/nestjs-nhost';
import { tracedFetch } from '@usex/nestjs-nhost/telemetry';
import { nhostMetrics } from '@usex/nestjs-nhost/metrics';
import { Registry } from 'prom-client';

function required(name: string) {
  const value = process.env[name];
  if (!value) throw Error('Missing ' + name);
  return value;
}

/** Start one metrics registry per app, even in the same process. */
export function projects() {
  const registry = new Registry();
  const observe = nhostMetrics(registry);

  const main = NhostModule.forRootAsync({
    admin: true,
    useFactory: () => {
      const port = (name: string, defaultPort: number) =>
        'http://127.0.0.1:' + (process.env[name] ?? defaultPort);
      const options: ProjectOptions = {
        authUrl: process.env.AUTH_URL ?? port('AUTH_PORT', 14009) + '/v1',
        graphqlUrl:
          process.env.GRAPHQL_URL ?? port('GRAPH_PORT', 18089) + '/v1/graphql',
        functionsUrl:
          process.env.FUNCTIONS_URL ?? port('FUNCTIONS_PORT', 13009),
        storageUrl:
          process.env.STORAGE_URL ?? port('STORAGE_PORT', 15009) + '/v1',
        jwt: {
          key: Buffer.from(required('LOCAL_JWT')),
          algorithms: ['HS256'],
        },
        admin: { adminSecret: required('LOCAL_ADMIN') },
        configure: [
          ({ graphql }) => graphql.pushChainFunction(tracedFetch('graphql')),
        ],
        cookie: '__Host-document',
        timeoutMs: 5000,
        observe,
        correlationId: () => crypto.randomUUID(),
      };
      const secondary = process.env.SECOND_SUBDOMAIN;
      const projects: Record<string, ProjectOptions> = { main: options };
      if (secondary)
        projects.secondary = {
          subdomain: secondary,
          region: required('SECOND_REGION'),
          jwt: {
            key: new URL(required('SECOND_JWKS')),
            algorithms: ['RS256'],
            issuer: required('SECOND_ISSUER'),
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
