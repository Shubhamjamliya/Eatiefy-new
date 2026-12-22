// In-flight dedupe + short TTL caches, ported from Frontend/src/services/api/index.js
// (createInFlightCache, publicGetOnce and the per-endpoint "Once" helpers).
import { store } from "../storage";

export function stableStringify(value) {
  if (value === null || value === undefined) return String(value);
  if (typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(value[k])}`).join(",")}}`;
}

// Responses served from a saved copy ("stale") register here, so a screen can pick up the fresh
// copy when the background refresh lands: whenFresh(res, (fresh) => ...).
const freshByStale = new WeakMap();
export function whenFresh(res, callback) {
  const pending = res && typeof res === "object" ? freshByStale.get(res) : null;
  if (pending) pending.then((fresh) => fresh && callback(fresh)).catch(() => {});
}

const DISK_PREFIX = "swr:";
const MAX_DISK_BYTES = 1_200_000; // AsyncStorage on Android struggles past ~2 MB per value.
const hashKey = (text) => {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
};

// In-flight dedupe + TTL cache. With `maxStaleMs` it becomes stale-while-revalidate: an entry older
// than ttlMs (but younger than maxStaleMs) is returned at once and refreshed in the background.
// With `persistAs` entries also live on the phone, so even the first visit after the app restarts
// opens with data instead of a skeleton.
export function createInFlightCache({ ttlMs, maxStaleMs = 0, persistAs = null }) {
  const inFlight = new Map();
  const cached = new Map();
  const swr = maxStaleMs > ttlMs;
  const maxAge = swr ? maxStaleMs : ttlMs;

  const diskKey = (key) => `${DISK_PREFIX}${persistAs}:${hashKey(key)}`;
  const persist = (key, entry) => {
    if (!persistAs) return;
    try {
      const json = JSON.stringify({ k: key, t: entry.t, v: entry.v });
      if (json.length <= MAX_DISK_BYTES) store.set(diskKey(key), { k: key, t: entry.t, v: entry.v });
    } catch {
      // The cache is best effort.
    }
  };
  const readDisk = async (key) => {
    if (!persistAs) return null;
    const saved = await store.get(diskKey(key));
    if (!saved || saved.k !== key || Date.now() - saved.t > maxAge) return null;
    return { t: saved.t, v: saved.v };
  };

  const fetchAndStore = (key, factory) => {
    if (inFlight.has(key)) return inFlight.get(key);
    const p = Promise.resolve()
      .then(factory)
      .then((res) => {
        const entry = { t: Date.now(), v: res };
        cached.set(key, entry);
        persist(key, entry);
        return res;
      })
      .finally(() => {
        inFlight.delete(key);
      });
    inFlight.set(key, p);
    return p;
  };

  const serveStale = (key, entry, factory) => {
    if (Date.now() - entry.t > ttlMs) {
      const refresh = fetchAndStore(key, factory);
      refresh.catch(() => {}); // a failed refresh keeps the saved copy
      if (entry.v && typeof entry.v === "object") freshByStale.set(entry.v, refresh);
    }
    return entry.v;
  };

  const getOrCreate = (key, factory) => {
    const hit = cached.get(key);
    if (hit) {
      const age = Date.now() - hit.t;
      if (age <= ttlMs) return Promise.resolve(hit.v);
      if (swr && age <= maxAge) return Promise.resolve(serveStale(key, hit, factory));
      cached.delete(key);
    }
    if (inFlight.has(key)) return inFlight.get(key);
    if (!persistAs) return fetchAndStore(key, factory);
    // Not in memory: the copy on the phone is read in a few ms, far faster than the network.
    return readDisk(key).then((entry) => {
      if (inFlight.has(key)) return inFlight.get(key);
      if (entry && swr) {
        cached.set(key, entry);
        return serveStale(key, entry, factory);
      }
      return fetchAndStore(key, factory);
    });
  };

  const invalidate = (key) => {
    if (key === undefined) cached.clear();
    else {
      cached.delete(key);
      if (persistAs) store.remove(diskKey(key));
    }
  };

  return { getOrCreate, invalidate };
}

// Single-key variant used by the web for /auth/me, /user/wallet and /user/addresses.
export function createSingleFlight(fetcher, ttlMs) {
  let inFlight = null;
  let cached = null;
  let cacheTime = 0;

  const run = () => {
    if (cached && Date.now() - cacheTime < ttlMs) return Promise.resolve(cached);
    if (!inFlight) {
      inFlight = fetcher()
        .then((res) => {
          cached = res;
          cacheTime = Date.now();
          return res;
        })
        .finally(() => {
          inFlight = null;
        });
    }
    return inFlight;
  };

  run.invalidate = () => {
    cached = null;
    cacheTime = 0;
  };

  return run;
}

// `_ts` is a cache-buster at several web call sites; it never takes part in the key.
export function withoutTs(params) {
  if (!params || typeof params !== "object") return params;
  const next = { ...params };
  delete next._ts;
  return next;
}
