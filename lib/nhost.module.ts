import { Module, type DynamicModule } from '@nestjs/common';

import type {
  NhostOptions,
  NhostAsyncOptions,
} from './interfaces/nhost-module-options.interface.js';
import { NhostRegistryModule } from './nhost-registry.module.js';
import { createNhostProviders } from './nhost.providers.js';
import { check } from './utils/nhost-error.util.js';

/** Nest dynamic module for independent Nhost projects. */
@Module({})
export class NhostModule {
  /** Register one synchronous project. */
  static forRoot(options: NhostOptions = {}): DynamicModule {
    return this.forRootAsync({
      name: options.name,
      global: options.global,
      useFactory: () => options,
      admin: !!options.admin,
    });
  }
  /** Register exactly one factory, class or existing Nest provider. */
  static forRootAsync(options: NhostAsyncOptions): DynamicModule {
    const { setup, registration } = createNhostProviders(options);
    return {
      module: NhostModule,
      global: options.global,
      imports: [NhostRegistryModule, ...(options.imports ?? [])],
      providers: [...setup, ...registration],
      exports: [NhostRegistryModule, ...registration],
    };
  }
  /** Re-export a root into a feature module. Pass its module import for non-global providers. */
  static forFeature(root: DynamicModule): DynamicModule {
    check(
      root.module === NhostModule,
      'Pass the same Nhost root module instance to forFeature',
    );
    return { module: NhostModule, imports: [root], exports: [NhostModule] };
  }
}
