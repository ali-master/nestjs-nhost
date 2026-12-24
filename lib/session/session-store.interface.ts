/** Implement atomic compare-and-swap. Missing and expired rows compare as null. */
export interface SessionStore {
  get(key: string): Promise<string | null>;
  swap(
    key: string,
    expected: string | null,
    value: string | null,
    ttlMs: number,
  ): Promise<boolean>;
  /** Enumerate live keys by exact namespace prefix, without secret values. */
  keys(prefix: string): AsyncIterable<string>;
}
