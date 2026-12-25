import type { SessionStore } from '../../lib/session/index.js';
export function memory() {
  const map = new Map<string, string>();
  const store: SessionStore = {
    get: async (k) => map.get(k) ?? null,
    async swap(k, expected, value) {
      if ((map.get(k) ?? null) !== expected) return false;
      if (value == null) map.delete(k);
      else map.set(k, value);
      return true;
    },
    async *keys(p) {
      for (const k of map.keys()) if (k.startsWith(p)) yield k;
    },
  };
  return store;
}
