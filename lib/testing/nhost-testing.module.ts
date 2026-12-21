import { NhostModule } from '../nhost.module.js';
import { NhostMockClient } from './nhost-mock.client.js';

/** Install a named mock including request and guard providers. */
export class NhostTestingModule {
  /** Include in TestingModule imports without Jest or Vitest as runtime dependencies. */
  static forRoot(mock = new NhostMockClient(), name?: string) {
    return NhostModule.forRoot({
      name,
      client: mock.client,
      fetch: mock.fetch,
      jwt: mock.jwt,
    });
  }
}
