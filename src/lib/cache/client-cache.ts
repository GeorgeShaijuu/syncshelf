/**
 * Persistent Storage-First Client Cache with Hashed Keys & Integrity Checksums.
 *
 * - Stores all payloads in browser localStorage using hashed storage keys (`syncshelf_h1:<hash>`)
 *   and an encoded integrity envelope (`{ v, h, t, p, c }`).
 * - Backed by an in-memory Map for 0ms synchronous reads on every screen.
 * - Retains stale payloads across reloads/offline states while background delta sync catches up.
 */

export interface CacheMeta {
  timestamp: number;
  digest: string;
  cursor?: string | null;
}

interface HashedStorageEnvelope {
  v: 1;
  /** Integrity hash computed over payload + timestamp */
  h: string;
  /** Timestamp (ms) when written */
  t: number;
  /** Encoded payload string (UTF-8 safe base64) */
  p: string;
  /** Optional cursor/etag context from previous sync */
  c?: string | null;
}

interface MemoryCacheEntry<T> {
  data: T;
  timestamp: number;
  digest: string;
  cursor?: string | null;
}

const LEGACY_PREFIX = "syncshelf_cache_v1:";
const HASHED_PREFIX = "syncshelf_h1:";

const memoryCache = new Map<string, MemoryCacheEntry<any>>();
const listeners = new Map<string, Set<() => void>>();
const hashedToLogicalKey = new Map<string, string>();

/**
 * Deterministic 64-bit FNV-1a hex digest for synchronous client-side hashing
 * of storage keys and cache integrity verification.
 */
export function computeClientHash(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x811c9dc5 ^ 0x9e3779b9;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch ^ (i & 0xff);
    h2 = Math.imul(h2, 0x01000193);
  }
  const part1 = (h1 >>> 0).toString(16).padStart(8, "0");
  const part2 = (h2 >>> 0).toString(16).padStart(8, "0");
  return `${part1}${part2}`;
}

function getHashedStorageKey(logicalKey: string): string {
  const hashed = `${HASHED_PREFIX}${computeClientHash(logicalKey)}`;
  hashedToLogicalKey.set(hashed, logicalKey);
  return hashed;
}

function encodeUtf8Base64(text: string): string {
  if (typeof window === "undefined" || typeof btoa !== "function") {
    return Buffer.from(text, "utf8").toString("base64");
  }
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function decodeUtf8Base64(b64: string): string {
  if (typeof window === "undefined" || typeof atob !== "function") {
    return Buffer.from(b64, "base64").toString("utf8");
  }
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

function notifyListeners(key: string) {
  const subs = listeners.get(key);
  if (!subs) return;
  for (const cb of subs) {
    try {
      cb();
    } catch {}
  }
}

function readFromStorage<T>(logicalKey: string): MemoryCacheEntry<T> | null {
  if (typeof window === "undefined") return null;

  // 1. Primary hashed storage envelope
  try {
    const hashedKey = getHashedStorageKey(logicalKey);
    const raw = window.localStorage.getItem(hashedKey);
    if (raw) {
      const env = JSON.parse(raw) as HashedStorageEnvelope;
      if (env && env.v === 1 && typeof env.p === "string" && typeof env.t === "number") {
        const jsonPayload = decodeUtf8Base64(env.p);
        const expectedHash = computeClientHash(`${logicalKey}:${env.t}:${jsonPayload}`);
        if (env.h === expectedHash) {
          return {
            data: JSON.parse(jsonPayload) as T,
            timestamp: env.t,
            digest: env.h,
            cursor: env.c ?? null,
          };
        }
      }
    }
  } catch {}

  // 2. Fallback read from legacy unhashed prefix (auto-migrates on next write)
  try {
    const legacyRaw = window.localStorage.getItem(`${LEGACY_PREFIX}${logicalKey}`);
    if (legacyRaw) {
      const parsed = JSON.parse(legacyRaw) as { data: T; timestamp: number };
      if (parsed && typeof parsed.timestamp === "number" && "data" in parsed) {
        const jsonPayload = JSON.stringify(parsed.data);
        const entry: MemoryCacheEntry<T> = {
          data: parsed.data,
          timestamp: parsed.timestamp,
          digest: computeClientHash(`${logicalKey}:${parsed.timestamp}:${jsonPayload}`),
          cursor: null,
        };
        writeToStorage(logicalKey, entry);
        window.localStorage.removeItem(`${LEGACY_PREFIX}${logicalKey}`);
        return entry;
      }
    }
  } catch {}

  return null;
}

function writeToStorage<T>(logicalKey: string, entry: MemoryCacheEntry<T>): void {
  if (typeof window === "undefined") return;
  try {
    const jsonPayload = JSON.stringify(entry.data);
    const envelope: HashedStorageEnvelope = {
      v: 1,
      h: entry.digest,
      t: entry.timestamp,
      p: encodeUtf8Base64(jsonPayload),
      ...(entry.cursor !== undefined ? { c: entry.cursor } : {}),
    };
    window.localStorage.setItem(getHashedStorageKey(logicalKey), JSON.stringify(envelope));
  } catch {
    // Ignore storage quota exceeded or private browsing restrictions
  }
}

function removeFromStorage(logicalKey: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(getHashedStorageKey(logicalKey));
    window.localStorage.removeItem(`${LEGACY_PREFIX}${logicalKey}`);
  } catch {}
}

// Listen for cross-tab localStorage updates so caches stay coherent across browser tabs
if (typeof window !== "undefined") {
  window.addEventListener("storage", (e) => {
    if (!e.key || !e.key.startsWith(HASHED_PREFIX)) return;
    const logicalKey = hashedToLogicalKey.get(e.key);
    if (!logicalKey) return;

    if (e.newValue === null) {
      memoryCache.delete(logicalKey);
    } else {
      const loaded = readFromStorage(logicalKey);
      if (loaded) {
        memoryCache.set(logicalKey, loaded);
      }
    }
    notifyListeners(logicalKey);
  });
}

export function getClientCachedData<T>(key: string, _maxAgeMs = 60000): T | null {
  let entry = memoryCache.get(key) as MemoryCacheEntry<T> | undefined;
  if (!entry) {
    const stored = readFromStorage<T>(key);
    if (stored) {
      entry = stored;
      memoryCache.set(key, stored);
    }
  }
  if (!entry) return null;
  // Storage-first: always return cached payload immediately (caller revalidates asynchronously if stale)
  return entry.data;
}

export function getClientCacheMeta(key: string): CacheMeta | null {
  let entry = memoryCache.get(key);
  if (!entry) {
    const stored = readFromStorage(key);
    if (stored) {
      entry = stored;
      memoryCache.set(key, stored);
    }
  }
  if (!entry) return null;
  return {
    timestamp: entry.timestamp,
    digest: entry.digest,
    cursor: entry.cursor ?? null,
  };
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

export function setClientCachedData<T>(
  key: string,
  data: T,
  options?: { cursor?: string | null }
): void {
  const timestamp = Date.now();
  const jsonPayload = JSON.stringify(data);
  const entry: MemoryCacheEntry<T> = {
    data,
    timestamp,
    digest: computeClientHash(`${key}:${timestamp}:${jsonPayload}`),
    cursor: options?.cursor ?? null,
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
      const legacyMatches: string[] = [];
      for (let i = 0; i < window.localStorage.length; i++) {
        const k = window.localStorage.key(i);
        if (k && k.startsWith(`${LEGACY_PREFIX}${prefix}`)) {
          legacyMatches.push(k);
        }
      }
      for (const k of legacyMatches) {
        window.localStorage.removeItem(k);
      }
    } catch {}
  }
}

export function subscribeClientCache(key: string, callback: () => void): () => void {
  let subs = listeners.get(key);
  if (!subs) {
    subs = new Set();
    listeners.set(key, subs);
  }
  subs.add(callback);
  return () => {
    subs?.delete(callback);
  };
}
