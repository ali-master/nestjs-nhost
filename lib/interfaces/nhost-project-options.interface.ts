import type { NhostClient, NhostClientOptions } from '@nhost/nhost-js';
import type { JWTVerifyGetKey } from 'jose';
import type { AdminSessionOptions, FetchFunction } from '@nhost/nhost-js/fetch';
import type { SessionStorageBackend } from '@nhost/nhost-js/session';

import type { RequestLike } from './nhost-request.interface.js';
import type { NHOST_SERVICES } from '../nhost.constants.js';

/** Service names shared by configuration, transport and DI. */
export type Service = (typeof NHOST_SERVICES)[number];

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
