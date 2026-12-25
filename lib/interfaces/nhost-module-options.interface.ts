import type {
  ExecutionContext,
  FactoryProvider,
  ModuleMetadata,
  Type,
} from '@nestjs/common';

import type { ProjectOptions } from './nhost-project-options.interface.js';
import type { RequestLike } from './nhost-request.interface.js';

/** Root registration options. */
export interface NhostOptions extends ProjectOptions {
  /** Unique project name, default is default. */
  name?: string;
  /** Export providers globally within this Nest application. */
  global?: boolean;
  /** Opt-in opaque handle resolver. Do not mix it with bearer authentication. */
  session?: import('../session/nhost-session.service.js').SessionOptions & {
    resolve: (request: RequestLike) => string | undefined;
  };
  /** Resolve an allowlisted project from application configuration. */
  tenants?: {
    /** Select a key only. Never return a URL. */
    resolve: (request: RequestLike) => string;
    /** Trusted projects keyed by tenant ID. */
    projects: Readonly<Record<string, ProjectOptions>>;
    /** Maximum reusable projects. Zero disables reuse. */
    capacity?: number;
  };
  /** Extract the actual request from non-HTTP Nest contexts. */
  context?: (context: ExecutionContext) => RequestLike;
}

/** Resolve connection configuration through a Nest provider. */
export interface NhostOptionsFactory {
  /** Secrets can be loaded asynchronously during module initialization. */
  createNhostOptions(): ProjectOptions | NhostOptions | Promise<NhostOptions>;
}

/** A single Nest options source. Registration identity must be known before DI. */
export interface NhostAsyncOptions extends Pick<ModuleMetadata, 'imports'> {
  /** Register the explicit admin token. Credentials come from the resolved configuration. */
  admin?: boolean;
  /** Static injection name. */
  name?: string;
  /** Static visibility. */
  global?: boolean;
  /** Factory dependencies resolved by Nest. */
  inject?: FactoryProvider['inject'];
  /** Resolve settings from injected services. */
  useFactory?: FactoryProvider<
    NhostOptions | Promise<NhostOptions>
  >['useFactory'];
  /** Instantiate a dedicated options provider. */
  useClass?: Type<NhostOptionsFactory>;
  /** Reuse a provider exported from imports. */
  useExisting?: Type<NhostOptionsFactory>;
}
