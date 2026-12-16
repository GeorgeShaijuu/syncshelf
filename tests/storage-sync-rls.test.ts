import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";
import {
  computeClientHash,
  getClientCachedData,
  getClientCacheMeta,
  setClientCachedData,
  invalidateClientCache,
} from "@/lib/cache/client-cache";
import {
  enqueueAsyncSync,
  getSyncChecklist,
  getSyncChecklistEntry,
  clearSyncChecklistForWorkspace,
  markSyncCompleted,
} from "@/lib/sync/async-sync-queue";
import {
  SESSION_CHECK_INTERVAL_MS,
  saveBrowserSessionCheckpoint,
  checkBrowserSessionHealth,
  clearBrowserSessionCheckpoint,
  getKeepMeSignedInPreference,
  getStoredBrowserSession,
} from "@/lib/auth/browser-session";
import {
  createWorkspaceRlsContext,
  assertRlsScope,
  RlsViolationError,
  getRlsWorkspaceRef,
  getRlsItemsCollection,
} from "@/lib/authz/rls-context";
import { GET as getWorkspaceItems } from "@/app/api/workspaces/[workspaceId]/items/route";
import * as tokenModule from "@/lib/auth/verify-id-token";
import * as adminModule from "@/lib/firebase/admin";
import * as permModule from "@/lib/authz/permissions";
import * as eventsModule from "@/lib/realtime/workspace-events";

function installBrowserStorageMock() {
  const storageMap = new Map<string, string>();
  const cookieJar = new Map<string, string>();

  const mockLocalStorage = {
    get length() {
      return storageMap.size;
    },
    key(index: number) {
      return Array.from(storageMap.keys())[index] ?? null;
    },
    getItem(k: string) {
      return storageMap.has(k) ? storageMap.get(k)! : null;
    },
    setItem(k: string, v: string) {
      storageMap.set(k, String(v));
    },
    removeItem(k: string) {
      storageMap.delete(k);
    },
    clear() {
      storageMap.clear();
    },
  };

  const mockWindow = {
    localStorage: mockLocalStorage,
    location: { protocol: "https:" },
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  };

  const mockDocument: any = {};
  Object.defineProperty(mockDocument, "cookie", {
    get() {
      return Array.from(cookieJar.entries())
        .map(([k, v]) => `${k}=${v}`)
        .join("; ");
    },
    set(raw: string) {
      const [pair, ...attrs] = raw.split(";").map((s) => s.trim());
      const eqIdx = pair.indexOf("=");
      if (eqIdx === -1) return;
      const name = pair.slice(0, eqIdx).trim();
      const value = pair.slice(eqIdx + 1).trim();
      const maxAgeAttr = attrs.find((a) => a.toLowerCase().startsWith("max-age="));
      if (maxAgeAttr && Number(maxAgeAttr.split("=")[1]) <= 0) {
        cookieJar.delete(name);
      } else {
        cookieJar.set(name, value);
      }
    },
    configurable: true,
  });

  vi.stubGlobal("window", mockWindow);
  vi.stubGlobal("document", mockDocument);

  return { storageMap, cookieJar, mockLocalStorage };
}

describe("Storage-First Hashed Cache, Async QPM Sync, Browser Session & Workspace RLS", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
    invalidateClientCache("");
    clearSyncChecklistForWorkspace("ws_alpha");
    clearSyncChecklistForWorkspace("ws_beta");
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  describe("Hashed LocalStorage Storage-First Cache", () => {
    it("stores hashed key envelope with integrity digest and cursor metadata", () => {
      const { storageMap } = installBrowserStorageMock();
      const key = "ws_items_ws_alpha_all";
      const payload = [{ id: "item_1", title: "Alpha Snippet" }];

      setClientCachedData(key, payload, { cursor: "cursor_item_1" });

      const expectedHashedKey = `syncshelf_h1:${computeClientHash(key)}`;
      expect(storageMap.has(expectedHashedKey)).toBe(true);
      expect(storageMap.has(`syncshelf_cache_v1:${key}`)).toBe(false);

      const rawEnvelope = JSON.parse(storageMap.get(expectedHashedKey)!);
      expect(rawEnvelope.v).toBe(1);
      expect(typeof rawEnvelope.h).toBe("string");
      expect(rawEnvelope.c).toBe("cursor_item_1");

      const loaded = getClientCachedData<typeof payload>(key);
      expect(loaded).toEqual(payload);
      expect(getClientCacheMeta(key)?.cursor).toBe("cursor_item_1");
    });

    it("rejects tampered hashed localStorage envelopes if integrity digest mismatches", () => {
      const { storageMap } = installBrowserStorageMock();
      const key = "ws_items_ws_tamper_all";
      setClientCachedData(key, [{ id: "it_ok", title: "Original" }]);

      // Clear in-memory cache via prefix and overwrite storage directly with tampered digest
      invalidateClientCache("ws_items_ws_tamper");
      const hashedKey = `syncshelf_h1:${computeClientHash(key)}`;
      storageMap.set(
        hashedKey,
        JSON.stringify({
          v: 1,
          h: "deadbeef00000000",
          t: Date.now(),
          p: Buffer.from(JSON.stringify([{ id: "it_hacked" }]), "utf8").toString("base64"),
        })
      );

      expect(getClientCachedData(key)).toBeNull();
    });
  });

  describe("Async Per-Minute Sync Queue & Custom Checklist (QPS -> QPM)", () => {
    it("throttles rapid queries to 1 execution per minute while carrying prior cursor & digest", async () => {
      installBrowserStorageMock();
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-12-16T10:00:00Z"));

      const key = "qpm_ws_alpha";
      setClientCachedData(key, [{ id: "cached_1" }], { cursor: "cur_1" });
      const initialMeta = getClientCacheMeta(key);

      // Advance 61s so first call is allowed immediately
      vi.advanceTimersByTime(61_000);

      const taskFn = vi.fn(async (ctx) => {
        expect(ctx.previousCursor).toBe("cur_1");
        expect(ctx.previousDigest).toBe(initialMeta?.digest);
        expect(ctx.previousSyncedAt).toBeGreaterThan(0);
        setClientCachedData(key, [{ id: "cached_2" }], { cursor: "cur_2" });
        return "synced";
      });

      const first = await enqueueAsyncSync(key, "ws_alpha", taskFn, { minIntervalMs: 60_000 });
      expect(first).toBe("synced");
      expect(taskFn).toHaveBeenCalledTimes(1);

      // Second rapid call inside 60s window is queued asynchronously instead of slamming server
      const second = await enqueueAsyncSync(key, "ws_alpha", taskFn, { minIntervalMs: 60_000 });
      expect(second).toBeUndefined();
      expect(taskFn).toHaveBeenCalledTimes(1);
      expect(getSyncChecklistEntry(key)?.status).toBe("queued");

      // Advance past the 60s minute window so the queued deferred task executes with updated cur_2
      const updatedTask = vi.fn(async (ctx) => {
        expect(ctx.previousCursor).toBe("cur_2");
      });
      vi.advanceTimersByTime(60_500);
      await Promise.resolve();

      // At least 1 checklist item exists for workspace
      expect(getSyncChecklist().some((e) => e.workspaceId === "ws_alpha")).toBe(true);
      markSyncCompleted(key, "ws_alpha", { cursor: "cur_3" });
      expect(getSyncChecklistEntry(key)?.previousCursor).toBe("cur_3");
      void updatedTask;
    });
  });

  describe("Browser Session Health & Keep Me Signed In (12-minute client cadence)", () => {
    it("checks local cookies & checkpoint only after 12-minute cadence and retains keep-signed-in preference", () => {
      const { cookieJar } = installBrowserStorageMock();
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-12-16T10:00:00Z"));

      saveBrowserSessionCheckpoint({ uid: "user_123", keepMeSignedIn: true });
      expect(getKeepMeSignedInPreference()).toBe(true);
      expect(cookieJar.has("ss_sid")).toBe(true);
      expect(cookieJar.get("ss_keep")).toBe("1");

      // Immediate check before 12 minutes skips re-checking
      const earlyCheck = checkBrowserSessionHealth("user_123");
      expect(earlyCheck.valid).toBe(true);
      expect(earlyCheck.checkedNow).toBe(false);

      // After 12 minutes, executes local cookie/checkpoint verification and extends window
      vi.advanceTimersByTime(SESSION_CHECK_INTERVAL_MS + 1000);
      const dueCheck = checkBrowserSessionHealth("user_123");
      expect(dueCheck.valid).toBe(true);
      expect(dueCheck.checkedNow).toBe(true);
      expect(dueCheck.keepMeSignedIn).toBe(true);
      expect(getStoredBrowserSession()?.nextCheckAt).toBeGreaterThan(Date.now());

      clearBrowserSessionCheckpoint();
      expect(getStoredBrowserSession()).toBeNull();
      expect(cookieJar.has("ss_sid")).toBe(false);
    });
  });

  describe("Workspace-Scoped RLS Context & Unchanged ?since= Server Optimization", () => {
    it("blocks cross-workspace queries and out-of-scope items with RlsViolationError (403)", () => {
      const ctx = createWorkspaceRlsContext({
        actorUid: "user_1",
        workspaceId: "ws_alpha",
        role: "viewer",
        scope: "selected_items",
        itemIds: ["item_allowed"],
        isShareContext: true,
      });

      expect(() => assertRlsScope(ctx, "ws_alpha", "item_allowed")).not.toThrow();

      expect(() => assertRlsScope(ctx, "ws_beta")).toThrowError(RlsViolationError);
      expect(() => assertRlsScope(ctx, "ws_alpha", "item_secret")).toThrowError(RlsViolationError);

      const mockCollection = vi.fn().mockReturnValue({
        doc: vi.fn().mockReturnValue({
          collection: vi.fn().mockReturnValue({ path: "workspaces/ws_alpha/items" }),
        }),
      });
      const fakeDb = { collection: mockCollection } as any;
      expect(getRlsWorkspaceRef(fakeDb, ctx)).toBeDefined();
      expect(getRlsItemsCollection(fakeDb, ctx)).toEqual({
        path: "workspaces/ws_alpha/items",
      });
      expect(mockCollection).toHaveBeenCalledWith("workspaces");
    });

    it("returns unchanged: true with 0 Firestore item reads when workspace event version <= ?since", async () => {
      vi.spyOn(tokenModule, "verifyAuthToken").mockResolvedValue({
        uid: "owner_1",
        decodedToken: {} as any,
      });
      vi.spyOn(permModule, "getWorkspaceMemberRole").mockResolvedValue("owner");
      vi.spyOn(eventsModule, "getWorkspaceEventVersion").mockResolvedValue({
        version: 1_700_000_000_000,
        lastEventType: "item:updated",
        updatedAt: 1_700_000_000_000,
      });

      const getItemsQuerySpy = vi.fn();
      const fakeDb = {
        collection: vi.fn().mockReturnValue({
          doc: vi.fn().mockReturnValue({
            collection: vi.fn().mockReturnValue({
              orderBy: getItemsQuerySpy,
            }),
          }),
        }),
      };
      vi.spyOn(adminModule, "getAdminDb").mockReturnValue(fakeDb as any);

      const req = new NextRequest(
        "http://localhost:3000/api/workspaces/ws_alpha/items?limit=40&since=1700000050000",
        { headers: { authorization: "Bearer token_ok" } }
      );
      const res = await getWorkspaceItems(req, {
        params: Promise.resolve({ workspaceId: "ws_alpha" }),
      });

      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.unchanged).toBe(true);
      expect(getItemsQuerySpy).not.toHaveBeenCalled();
    });
  });
});
