import type { NhostClient, StoredSession } from '@nhost/nhost-js';
import type { JWTPayload } from 'jose';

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
