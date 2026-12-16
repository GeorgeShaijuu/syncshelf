/**
 * Async Per-Minute Delta Sync Queue & Custom Sync Checklist.
 *
 * Reduces Queries-Per-Second (QPS) bursts into bounded Queries-Per-Minute (QPM)
 * asynchronous background updates, carrying previous sync context (`lastSyncedAt`,
 * `previousCursor`, `previousDigest`) so repeated navigations and tab switches
 * serve from hashed localStorage first and skip redundant Firestore reads.
 */

import { getClientCacheMeta } from "@/lib/cache/client-cache";

export type SyncChecklistStatus =
  | "queued"
  | "running"
  | "synced"
  | "rate_limited"
  | "deferred";

export interface SyncChecklistItem {
  key: string;
  workspaceId: string;
  status: SyncChecklistStatus;
  lastSyncedAt: number;
  nextAllowedAt: number;
  previousCursor: string | null;
  previousDigest: string | null;
  attemptCount: number;
  lastError?: string | null;
}

export interface SyncTaskContext {
  previousSyncedAt: number;
  previousCursor: string | null;
  previousDigest: string | null;
}

const DEFAULT_MIN_INTERVAL_MS = 60_000; // 1 query per minute per resource key
const GLOBAL_QPM_WINDOW_MS = 60_000;
const GLOBAL_MAX_READS_PER_MINUTE = 12;

const checklist = new Map<string, SyncChecklistItem>();
const pendingTimers = new Map<string, ReturnType<typeof setTimeout>>();
const inFlightTasks = new Map<string, Promise<unknown>>();
const globalReadTimestamps: number[] = [];

function pruneGlobalWindow(now: number): void {
  while (globalReadTimestamps.length > 0 && now - globalReadTimestamps[0] >= GLOBAL_QPM_WINDOW_MS) {
    globalReadTimestamps.shift();
  }
}

export function canExecuteGlobalReadNow(now = Date.now()): boolean {
  pruneGlobalWindow(now);
  return globalReadTimestamps.length < GLOBAL_MAX_READS_PER_MINUTE;
}

export function getSyncChecklist(): SyncChecklistItem[] {
  return Array.from(checklist.values()).sort((a, b) => b.lastSyncedAt - a.lastSyncedAt);
}

export function getSyncChecklistEntry(key: string): SyncChecklistItem | null {
  return checklist.get(key) || null;
}

export function clearSyncChecklistForWorkspace(workspaceId: string): void {
  for (const [k, item] of checklist.entries()) {
    if (item.workspaceId === workspaceId) {
      checklist.delete(k);
      const timer = pendingTimers.get(k);
      if (timer) {
        clearTimeout(timer);
        pendingTimers.delete(k);
      }
    }
  }
}

/**
 * Records a completed sync step into the checklist alongside its updated cursor/digest context.
 */
export function markSyncCompleted(
  key: string,
  workspaceId: string,
  opts?: { cursor?: string | null; digest?: string | null; minIntervalMs?: number }
): SyncChecklistItem {
  const now = Date.now();
  const existing = checklist.get(key);
  const meta = getClientCacheMeta(key);
  const interval = opts?.minIntervalMs ?? DEFAULT_MIN_INTERVAL_MS;

  const entry: SyncChecklistItem = {
    key,
    workspaceId,
    status: "synced",
    lastSyncedAt: now,
    nextAllowedAt: now + interval,
    previousCursor: opts?.cursor ?? meta?.cursor ?? existing?.previousCursor ?? null,
    previousDigest: opts?.digest ?? meta?.digest ?? existing?.previousDigest ?? null,
    attemptCount: (existing?.attemptCount ?? 0) + 1,
    lastError: null,
  };
  checklist.set(key, entry);
  return entry;
}

/**
 * Schedules or executes an asynchronous background read in QPM mode (at most once per interval),
 * passing prior sync cursor & digest context into `taskFn`.
 *
 * - Coalesces duplicate calls for the same key.
 * - Enforces both per-key interval (default 60s) and global reads-per-minute ceiling.
 * - Never blocks initial UI rendering (storage-first).
 */
export function enqueueAsyncSync<T>(
  key: string,
  workspaceId: string,
  taskFn: (context: SyncTaskContext) => Promise<T | void>,
  options?: {
    minIntervalMs?: number;
    force?: boolean;
  }
): Promise<T | undefined> {
  const inflight = inFlightTasks.get(key);
  if (inflight) {
    return inflight as Promise<T | undefined>;
  }

  const now = Date.now();
  const minIntervalMs = options?.minIntervalMs ?? DEFAULT_MIN_INTERVAL_MS;
  const meta = getClientCacheMeta(key);
  const existing = checklist.get(key);

  const lastSyncedAt = Math.max(existing?.lastSyncedAt ?? 0, meta?.timestamp ?? 0);
  const nextAllowedAt = options?.force ? now : Math.max(existing?.nextAllowedAt ?? 0, lastSyncedAt + minIntervalMs);

  const context: SyncTaskContext = {
    previousSyncedAt: lastSyncedAt,
    previousCursor: existing?.previousCursor ?? meta?.cursor ?? null,
    previousDigest: existing?.previousDigest ?? meta?.digest ?? null,
  };

  const runTask = async (): Promise<T | undefined> => {
    const runAt = Date.now();
    if (!options?.force && !canExecuteGlobalReadNow(runAt)) {
      checklist.set(key, {
        key,
        workspaceId,
        status: "rate_limited",
        lastSyncedAt,
        nextAllowedAt: runAt + minIntervalMs,
        previousCursor: context.previousCursor,
        previousDigest: context.previousDigest,
        attemptCount: existing?.attemptCount ?? 0,
        lastError: "Deferred to preserve per-minute quota",
      });
      return undefined;
    }

    globalReadTimestamps.push(runAt);
    checklist.set(key, {
      key,
      workspaceId,
      status: "running",
      lastSyncedAt,
      nextAllowedAt: runAt + minIntervalMs,
      previousCursor: context.previousCursor,
      previousDigest: context.previousDigest,
      attemptCount: (existing?.attemptCount ?? 0) + 1,
      lastError: null,
    });

    const p = (async () => {
      try {
        const result = await taskFn(context);
        const latestMeta = getClientCacheMeta(key);
        checklist.set(key, {
          key,
          workspaceId,
          status: "synced",
          lastSyncedAt: Date.now(),
          nextAllowedAt: Date.now() + minIntervalMs,
          previousCursor: latestMeta?.cursor ?? context.previousCursor,
          previousDigest: latestMeta?.digest ?? context.previousDigest,
          attemptCount: (checklist.get(key)?.attemptCount ?? 0),
          lastError: null,
        });
        return result as T | undefined;
      } catch (err: any) {
        checklist.set(key, {
          key,
          workspaceId,
          status: "deferred",
          lastSyncedAt,
          nextAllowedAt: Date.now() + minIntervalMs,
          previousCursor: context.previousCursor,
          previousDigest: context.previousDigest,
          attemptCount: (checklist.get(key)?.attemptCount ?? 0),
          lastError: err?.message || "Sync deferred",
        });
        return undefined;
      } finally {
        inFlightTasks.delete(key);
      }
    })();

    inFlightTasks.set(key, p);
    return p;
  };

  if (now >= nextAllowedAt) {
    return runTask();
  }

  // Coalesce into a single asynchronous per-minute wakeup timer
  checklist.set(key, {
    key,
    workspaceId,
    status: "queued",
    lastSyncedAt,
    nextAllowedAt,
    previousCursor: context.previousCursor,
    previousDigest: context.previousDigest,
    attemptCount: existing?.attemptCount ?? 0,
    lastError: null,
  });

  if (!pendingTimers.has(key)) {
    const delayMs = Math.max(1000, nextAllowedAt - now);
    const timer = setTimeout(() => {
      pendingTimers.delete(key);
      void runTask();
    }, delayMs);
    pendingTimers.set(key, timer);
  }

  return Promise.resolve(undefined);
}
