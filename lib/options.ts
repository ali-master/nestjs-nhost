import type {
  ExecutionContext,
  FactoryProvider,
  ModuleMetadata,
  Type,
} from '@nestjs/common';
import type {
  NhostClient,
  NhostClientOptions,
  StoredSession,
} from '@nhost/nhost-js';
import type { AdminSessionOptions, FetchFunction } from '@nhost/nhost-js/fetch';
import type { SessionStorageBackend } from '@nhost/nhost-js/session';
import type { JWTPayload, JWTVerifyGetKey } from 'jose';

/** Nest scope and SDK service selectors. */
export type Service = 'graphql' | 'storage' | 'auth' | 'functions';

/** Minimum shape shared by HTTP adapters. */
export interface RequestLike {
  /** HTTP header names are normalized by the adapter. */
  headers: Record<string, string | string[] | undefined>;
}

/** Verified identity. Only signed claims participate in authorization. */
export interface Identity {
  /** Stable subject from the validated JWT. */
  id: string;
  /** Selected, authorized Hasura role. */
  role: string;
  /** Signed role membership. */
  roles: readonly string[];
  /** Validated top-level JWT payload. */
  claims: JWTPayload;
  /** Signed session variables from the configured namespace. */
  hasura: Record<string, unknown>;
}

/** Pin key source, algorithms and expected trust domain per project. */
export interface Verification {
  /** Local verification key, JOSE resolver or trusted remote JWKS URL. */
  key: Uint8Array | CryptoKey | JWTVerifyGetKey | URL;
  /** Explicit accepted signing algorithms. */
  algorithms: string[];
  /** Expected issuer when issued by this deployment. */
  issuer?: string | string[];
  /** Expected resource audience when issued. */
  audience?: string | string[];
  /** Override the Hasura namespace for customized deployments. */
  namespace?: string;
  /** Enforce the token type for deployments that issue typed session tokens. */
  typ?: string;
  /** Allow bounded clock drift in seconds. */
  clockTolerance?: number;
}

/** Sanitized per-service transport measurement. */
export interface Measurement {
  /** Fixed upstream service name. */
  service: Service;
  /** Elapsed time until headers or failure. */
  milliseconds: number;
  /** Zero indicates a transport failure. */
  status: number;
  /** Correlation value supplied by the application, never used as a metric label. */
  requestId?: string;
}

/** SDK settings plus server-specific controls for one trusted project. */
export interface ProjectOptions extends NhostClientOptions {
  /** Dedicated service client owned by the application. */
  client?: NhostClient;
  /** Construct a trusted singleton with SDK-only options. */
  clientFactory?: (
    options: NhostClientOptions,
  ) => NhostClient | Promise<NhostClient>;
  /** Opt in to a distinct administrative client. */
  admin?: AdminSessionOptions;
  /** Final fetch implementation, after SDK middleware. */
  fetch?: FetchFunction;
  /** Transport deadline in milliseconds. Zero disables it. */
  timeoutMs?: number;
  /** Observe sanitized measurements. */
  observe?: (event: Measurement) => void;
  /** Optional Nest-compatible logger. */
  logger?: { log(message: Measurement): void };
  /** Produce a trusted request identifier for propagation. */
  correlationId?: (request: RequestLike) => string;
  /** Verify credentials before request clients can propagate them. */
  jwt?: Verification;
  /** Override Authorization, still using Bearer syntax. */
  header?: string;
  /** Read an access token from this cookie when the header is absent. */
  cookie?: string;
  /** Replace header and cookie lookup with a trusted extractor. */
  extractToken?: (request: RequestLike) => string | undefined;
  /** Supply an independent backend per request. Never return a shared user session. */
  requestStorage?: (request: RequestLike) => SessionStorageBackend;
  /** Release resources associated with a custom service client. */
  dispose?: (client: NhostClient) => void | Promise<void>;
}

/** Root registration options. */
export interface NhostOptions extends ProjectOptions {
  /** Unique project name, default is default. */
  name?: string;
  /** Export providers globally within this Nest application. */
  global?: boolean;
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

/** One request, its project and a private mutable SDK session. */
export interface NhostRequest {
  /** Application-selected project key. */
  tenant: string;
  /** Server client bound to this request. */
  client: NhostClient;
  /** Absent on anonymous requests. */
  user?: Identity;
  /** Original verified bearer or session token. */
  accessToken?: string;
  /** Current SDK session, absent for bearer-only credentials. */
  readonly session: StoredSession | null;
}
