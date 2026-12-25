import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { decodeJwt } from 'jose';
import type { StoredSession } from '@nhost/nhost-js';
import type { SessionStore } from './session-store.interface.js';
import { NhostError } from '../errors/nhost.error.js';
import { check } from '../utils/nhost-error.util.js';

interface RecordData {
  session: StoredSession;
  expires: number;
  rotating?: string;
}
export interface SessionOptions {
  store: SessionStore;
  ttlMs: number;
  /** Opt in by specifying the threshold in seconds. */
  refreshThreshold?: number;
}
/** Opaque session handles. One owner per project and tenant. Never expose the store to browsers. */
export class NhostSessionService {
  private readonly prefix: string;
  constructor(
    namespace: string,
    private readonly options: SessionOptions,
    private readonly rotate: (token: string) => Promise<StoredSession>,
  ) {
    check(
      Number.isSafeInteger(options.ttlMs) &&
        options.ttlMs > 0 &&
        Number.isSafeInteger(options.refreshThreshold ?? 0) &&
        (options.refreshThreshold ?? 0) >= 0,
      'Invalid session lifetime',
    );
    this.prefix =
      'nhost:session:' + Buffer.from(namespace).toString('base64url') + ':';
  }
  private key(handle: string) {
    if (typeof handle !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(handle))
      throw new NhostError('session');
    return this.prefix + createHash('sha256').update(handle).digest('hex');
  }
  private async load(key: string) {
    const raw = await this.options.store.get(key);
    if (!raw) throw new NhostError('session');
    const row = JSON.parse(raw) as RecordData;
    if (row.expires <= Date.now()) throw new NhostError('expired');
    return { raw, row };
  }
  /** Store a trusted SDK sign-in response. */
  async create(session: StoredSession) {
    const handle = randomBytes(32).toString('base64url');
    const { store, ttlMs } = this.options;
    if (
      !session.accessToken ||
      !session.refreshToken ||
      !session.user?.id ||
      !(await store.swap(
        this.key(handle),
        null,
        JSON.stringify({ session, expires: Date.now() + ttlMs }),
        ttlMs,
      ))
    )
      throw new NhostError('session');
    return handle;
  }
  async read(handle: string): Promise<StoredSession> {
    const key = this.key(handle);
    const { store, refreshThreshold } = this.options;
    for (let attempt = 0; attempt < 80; attempt++) {
      const { raw, row } = await this.load(key);
      if (row.rotating) {
        await delay(25);
        continue;
      }
      // JWT expiry schedules refresh only. The project verifier authenticates every request.
      let exp: number | undefined;
      try {
        exp = decodeJwt(row.session.accessToken).exp;
      } catch {
        throw new NhostError('session');
      }
      if (
        refreshThreshold === undefined ||
        (exp && exp * 1000 > Date.now() + refreshThreshold * 1000)
      )
        return row.session;
      const claim = JSON.stringify({ ...row, rotating: randomUUID() });
      if (
        !(await store.swap(
          key,
          raw,
          claim,
          Math.max(1, row.expires - Date.now()),
        ))
      )
        continue;
      try {
        const next = await this.rotate(row.session.refreshToken);
        const ttl = row.expires - Date.now();
        if (
          !next.refreshToken ||
          next.user?.id !== row.session.user?.id ||
          ttl <= 0 ||
          !(await store.swap(
            key,
            claim,
            JSON.stringify({ ...row, session: next }),
            ttl,
          ))
        )
          throw new NhostError('session');
        return next;
      } catch (error) {
        await store.swap(key, claim, null, 0);
        throw error;
      }
    }
    throw new NhostError('timeout');
  }
  /** Locally revoke a handle, including in-flight rotation. */
  async revoke(handle: string) {
    return this.drop(this.key(handle));
  }
  private async drop(key: string, owner?: string) {
    for (;;) {
      const old = await this.options.store.get(key);
      if (!old || (owner && JSON.parse(old).session.user?.id !== owner))
        return false;
      if (await this.options.store.swap(key, old, null, 0)) return true;
    }
  }
  async *list(owner: string) {
    for await (const key of this.options.store.keys(this.prefix)) {
      if (!key.startsWith(this.prefix)) continue;
      const raw = await this.options.store.get(key);
      if (!raw) continue;
      const row = JSON.parse(raw) as RecordData;
      if (row.session.user?.id === owner && row.expires > Date.now())
        yield { id: key.slice(this.prefix.length), expiresAt: row.expires };
    }
  }
  async revokeDevice(owner: string, id: string) {
    if (!owner || !/^([a-f0-9]{64})$/.test(id)) throw new NhostError('session');
    return this.drop(this.prefix + id, owner);
  }
  async revokeAll(owner: string) {
    for await (const { id } of this.list(owner))
      await this.revokeDevice(owner, id);
  }
}
