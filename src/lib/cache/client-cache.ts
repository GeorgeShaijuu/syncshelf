/**
 * Persistent Client-Side Stale-While-Revalidate (SWR) Cache.
 * Backed by both an in-memory Map (for 0ms synchronous reads) and localStorage
 * (for instant hydration across reloads and cross-tab sync via storage events).
 */

interface CacheEntry<T> {
  data: T;
  timestamp: number;
}

const STORAGE_PREFIX = "syncshelf_cache_v1:";
const memoryCache = new Map<string, CacheEntry<any>>();
const listeners = new Map<string, Set<() => void>>();

function notifyListeners(key: string) {
  const subs = listeners.get(key);
  if (!subs) return;
  for (const cb of subs) {
    try {
      cb();
    } catch {}
  }
}

function readFromStorage<T>(key: string): CacheEntry<T> | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${key}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CacheEntry<T>;
    if (parsed && typeof parsed.timestamp === "number" && "data" in parsed) {
      return parsed;
    }
  } catch {}
  return null;
}

function writeToStorage<T>(key: string, entry: CacheEntry<T>): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(`${STORAGE_PREFIX}${key}`, JSON.stringify(entry));
  } catch {
    // Ignore storage quota exceeded or private browsing restrictions
  }
}

function removeFromStorage(key: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(`${STORAGE_PREFIX}${key}`);
  } catch {}
}

// Listen for cross-tab localStorage updates so caches stay coherent across browser tabs
if (typeof window !== "undefined") {
  window.addEventListener("storage", (e) => {
    if (!e.key || !e.key.startsWith(STORAGE_PREFIX)) return;
    const cacheKey = e.key.slice(STORAGE_PREFIX.length);
    if (e.newValue === null) {
      memoryCache.delete(cacheKey);
    } else {
      try {
        const parsed = JSON.parse(e.newValue) as CacheEntry<any>;
        if (parsed && typeof parsed.timestamp === "number") {
          memoryCache.set(cacheKey, parsed);
        }
      } catch {}
    }
    notifyListeners(cacheKey);
  });
}

export function getClientCachedData<T>(key: string, maxAgeMs = 60000): T | null {
  let entry = memoryCache.get(key) as CacheEntry<T> | undefined;
  if (!entry) {
    const stored = readFromStorage<T>(key);
    if (stored) {
      entry = stored;
      memoryCache.set(key, stored);
    }
  }
  if (!entry) return null;
  const isFresh = Date.now() - entry.timestamp < maxAgeMs;
  if (!isFresh) {
    // Stale, but returned for instant render while revalidating
    return entry.data;
  }
  return entry.data;
}

export function isClientCacheFresh(key: string, maxAgeMs = 60000): boolean {
  let entry = memoryCache.get(key);
  if (!entry) {
    const stored = readFromStorage(key);
    if (stored) {
      entry = stored;
      memoryCache.set(key, stored);
    }
  }
  if (!entry) return false;
  return Date.now() - entry.timestamp < maxAgeMs;
}

export function setClientCachedData<T>(key: string, data: T): void {
  const entry: CacheEntry<T> = {
    data,
    timestamp: Date.now(),
  };
  memoryCache.set(key, entry);
  writeToStorage(key, entry);
  notifyListeners(key);
}

export function invalidateClientCache(prefix: string): void {
  for (const key of Array.from(memoryCache.keys())) {
    if (key.startsWith(prefix)) {
      memoryCache.delete(key);
      removeFromStorage(key);
      notifyListeners(key);
    }
  }
  if (typeof window !== "undefined") {
    try {
      const toRemove: string[] = [];
      for (let i = 0; i < window.localStorage.length; i++) {
        const k = window.localStorage.key(i);
        if (k && k.startsWith(`${STORAGE_PREFIX}${prefix}`)) {
          toRemove.push(k.slice(STORAGE_PREFIX.length));
        }
      }
      for (const k of toRemove) {
        removeFromStorage(k);
        notifyListeners(k);
      }
    } catch {}
  }
}

export function subscribeClientCache(key: string, callback: () => void): () => void {
  let set = listeners.get(key);
  if (!set) {
    set = new Set();
    listeners.set(key, set);
  }
  set.add(callback);
  return () => {
    set?.delete(callback);
    if (set?.size === 0) listeners.delete(key);
  };
}
