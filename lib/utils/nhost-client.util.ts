import { withAdminSession, type NhostClientOptions } from '@nhost/nhost-js';

import { NHOST_SERVICES } from '../nhost.constants.js';
import type { ProjectOptions } from '../interfaces/nhost-project-options.interface.js';
import { createTransport, type ClientScope } from './nhost-transport.util.js';

/** Pass only SDK configuration to applications and factories. */
export function createClientOptions(
  o: ProjectOptions,
  scope: ClientScope = 'service',
): NhostClientOptions {
  const { authUrl, storageUrl, graphqlUrl, functionsUrl, subdomain, region } =
    o;
  return {
    authUrl,
    storageUrl,
    graphqlUrl,
    functionsUrl,
    subdomain,
    region,
    configure: [
      ...(scope === 'admin' && o.admin
        ? [withAdminSession(o.admin)]
        : (o.configure ?? [])),
      (clients) => {
        for (const s of NHOST_SERVICES) {
          const base = new URL(
            s === 'graphql' ? clients.graphql.url : clients[s].baseURL,
          );
          clients[s].pushChainFunction(createTransport(o, s, base, scope));
        }
      },
    ],
  };
}
