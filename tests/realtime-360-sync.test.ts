import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { POST as batchPublicShareItems } from "@/app/api/public/shares/[token]/items/batch/route";
import { PATCH as updateMemberRole } from "@/app/api/workspaces/[workspaceId]/members/[uid]/route";
import {
  getClientCachedData,
  setClientCachedData,
  invalidateClientCache,
  subscribeClientCache,
} from "@/lib/cache/client-cache";
import * as tokenModule from "@/lib/auth/verify-id-token";
import * as adminModule from "@/lib/firebase/admin";
import * as permModule from "@/lib/authz/permissions";
import * as shareAuthModule from "@/lib/shares/share-auth";
import * as auditModule from "@/lib/audit/audit-logger";
import * as eventsModule from "@/lib/realtime/workspace-events";

function createStatefulFirestore() {
  const store = new Map<string, any>();
  const clone = (v: any) => JSON.parse(JSON.stringify(v));

  const makeDocRef = (path: string): any => {
    const id = path.split("/").pop() || "";
    return {
      id,
      path,
      async get() {
        const data = store.get(path);
        return {
          id,
          exists: data !== undefined,
          data: () => (data !== undefined ? clone(data) : undefined),
          ref: makeDocRef(path),
        };
      },
      async set(data: any, opts?: { merge?: boolean }) {
        if (opts?.merge) {
          const prev = store.get(path) || {};
          store.set(path, { ...prev, ...clone(data) });
        } else {
          store.set(path, clone(data));
        }
      },
      async update(updates: any) {
        const prev = store.get(path);
        if (!prev) throw new Error(`Doc ${path} not found`);
        const next = { ...prev };
        for (const [k, v] of Object.entries(updates)) {
          if (v && typeof v === "object" && (v as any).__op === "arrayRemove") {
            const arr = Array.isArray(next[k]) ? next[k] : [];
            next[k] = arr.filter((x: any) => !(v as any).values.includes(x));
          } else {
            next[k] = clone(v);
          }
        }
        store.set(path, next);
      },
      async delete() {
        store.delete(path);
      },
      collection(sub: string) {
        return makeColRef(`${path}/${sub}`);
      },
    };
  };

  const makeQuery = (
    colPath: string,
    filters: Array<{ field: string; op: string; val: any }> = []
  ): any => ({
    where(field: string, op: string, val: any) {
      return makeQuery(colPath, [...filters, { field, op, val }]);
    },
    limit() {
      return makeQuery(colPath, filters);
    },
    async get() {
      const docs: any[] = [];
      const prefix = `${colPath}/`;
      const targetDepth = colPath.split("/").length + 1;
      for (const [docPath, data] of store.entries()) {
        if (docPath.startsWith(prefix) && docPath.split("/").length === targetDepth) {
          let match = true;
          for (const f of filters) {
            if (f.op === "==" && data[f.field] !== f.val) {
              match = false;
              break;
            }
          }
          if (match) {
            const id = docPath.slice(prefix.length);
            docs.push({
              id,
              exists: true,
              data: () => clone(data),
              ref: makeDocRef(docPath),
            });
          }
        }
      }
      return { docs, empty: docs.length === 0, size: docs.length };
    },
  });

  const makeColRef = (colPath: string): any => ({
    doc(id?: string) {
      const resolved = id || `doc_${Math.random().toString(36).slice(2, 10)}`;
      return makeDocRef(`${colPath}/${resolved}`);
    },
    where(field: string, op: string, val: any) {
      return makeQuery(colPath, [{ field, op, val }]);
    },
    async get() {
      return makeQuery(colPath).get();
    },
  });

  const db: any = {
    store,
    collection(name: string) {
      return makeColRef(name);
    },
    batch() {
      const ops: Array<() => Promise<void>> = [];
      return {
        set(ref: any, data: any, opts?: any) {
          ops.push(() => ref.set(data, opts));
        },
        update(ref: any, updates: any) {
          ops.push(() => ref.update(updates));
        },
        delete(ref: any) {
          ops.push(() => ref.delete());
        },
        async commit() {
          for (const op of ops) {
            await op();
          }
        },
      };
    },
    async runTransaction(fn: (tx: any) => Promise<any>) {
      const tx = {
        get: (ref: any) => ref.get(),
        set: (ref: any, data: any, opts?: any) => ref.set(data, opts),
        update: (ref: any, data: any) => ref.update(data),
        delete: (ref: any) => ref.delete(),
      };
      return fn(tx);
    },
  };

  return db;
}

describe("360° Realtime Sync & Instant Optimistic Infrastructure", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("notifies subscribers on client-cache set and invalidation", () => {
    const key = "test_sync_cache_key";
    let calls = 0;
    const unsub = subscribeClientCache(key, () => {
      calls++;
    });

    setClientCachedData(key, { hello: "world" });
    expect(getClientCachedData<{ hello: string }>(key)).toEqual({ hello: "world" });
    expect(calls).toBe(1);

    invalidateClientCache("test_sync_");
    expect(getClientCachedData(key)).toBeNull();
    expect(calls).toBe(2);

    unsub();
  });

  it("executes batch pin and batch delete on public shares for editors and publishes workspace events", async () => {
    const db = createStatefulFirestore();
    db.store.set("workspaces/ws_1/items/item_a", {
      id: "item_a",
      workspaceId: "ws_1",
      type: "text",
      title: "Alpha",
      content: "Alpha body",
      isPinned: false,
    });
    db.store.set("workspaces/ws_1/items/item_b", {
      id: "item_b",
      workspaceId: "ws_1",
      type: "text",
      title: "Beta",
      content: "Beta body",
      isPinned: false,
    });

    vi.spyOn(adminModule, "getAdminDb").mockReturnValue(db);
    vi.spyOn(tokenModule, "verifyAuthToken").mockResolvedValue({
      uid: "editor_1",
      email: "editor@example.com",
      displayName: "Editor",
      decodedToken: {} as any,
    });
    vi.spyOn(shareAuthModule, "verifyShareAccess").mockResolvedValue({
      authorized: true,
      workspaceId: "ws_1",
      shareId: "share_1",
      shareData: { scope: "workspace", itemIds: [] } as any,
      workspaceData: { name: "Test WS" },
      shareRef: db.collection("workspaces").doc("ws_1").collection("shares").doc("share_1"),
      effectivePermission: "editor",
      isWorkspaceMember: false,
      memberRole: null,
    });
    vi.spyOn(auditModule, "logAuditEvent").mockResolvedValue("evt_1");
    const publishSpy = vi
      .spyOn(eventsModule, "publishWorkspaceEvent")
      .mockResolvedValue(Date.now());

    // 1. Batch Pin
    const pinReq = new NextRequest("http://localhost:3000/api/public/shares/tok/items/batch", {
      method: "POST",
      headers: { authorization: "Bearer token", "content-type": "application/json" },
      body: JSON.stringify({ action: "pin", itemIds: ["item_a", "item_b"] }),
    });
    const pinRes = await batchPublicShareItems(pinReq, {
      params: Promise.resolve({ token: "tok" }),
    });
    expect(pinRes.status).toBe(200);
    const pinJson = await pinRes.json();
    expect(pinJson.affectedCount).toBe(2);
    expect(db.store.get("workspaces/ws_1/items/item_a").isPinned).toBe(true);
    expect(db.store.get("workspaces/ws_1/items/item_b").isPinned).toBe(true);
    expect(publishSpy).toHaveBeenCalledWith(
      "ws_1",
      expect.objectContaining({ type: "items:batch" })
    );

    // 2. Batch Delete
    const delReq = new NextRequest("http://localhost:3000/api/public/shares/tok/items/batch", {
      method: "POST",
      headers: { authorization: "Bearer token", "content-type": "application/json" },
      body: JSON.stringify({ action: "delete", itemIds: ["item_a"] }),
    });
    const delRes = await batchPublicShareItems(delReq, {
      params: Promise.resolve({ token: "tok" }),
    });
    expect(delRes.status).toBe(200);
    expect(db.store.has("workspaces/ws_1/items/item_a")).toBe(false);
    expect(db.store.has("workspaces/ws_1/items/item_b")).toBe(true);
  });

  it("rejects batch mutations on public shares when caller only has viewer permission", async () => {
    vi.spyOn(tokenModule, "verifyAuthToken").mockResolvedValue(null);
    vi.spyOn(shareAuthModule, "verifyShareAccess").mockResolvedValue({
      authorized: false,
      status: 403,
      error: "Write permission required for this action",
    });

    const req = new NextRequest("http://localhost:3000/api/public/shares/tok/items/batch", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "delete", itemIds: ["item_1"] }),
    });
    const res = await batchPublicShareItems(req, {
      params: Promise.resolve({ token: "tok" }),
    });
    expect(res.status).toBe(403);
  });

  it("syncs active share recipients and publishes share:updated when changing a member role", async () => {
    const db = createStatefulFirestore();
    db.store.set("workspaces/ws_1", { name: "Studio", ownerUid: "owner_1" });
    db.store.set("workspaces/ws_1/members/user_2", {
      uid: "user_2",
      email: "user2@example.com",
      role: "editor",
      status: "active",
    });
    db.store.set("users/user_2/workspaceMemberships/ws_1", {
      workspaceId: "ws_1",
      role: "editor",
    });
    db.store.set("workspaces/ws_1/shares/share_1", {
      shareId: "share_1",
      status: "active",
      invitedRecipients: [
        { email: "user2@example.com", permission: "editor", addedAt: "2026-01-01T00:00:00Z" },
      ],
    });
    db.store.set("workspaces/ws_1/sharedCollaborators/user_2", {
      uid: "user_2",
      email: "user2@example.com",
      role: "editor",
      status: "active",
    });

    vi.spyOn(adminModule, "getAdminDb").mockReturnValue(db);
    vi.spyOn(tokenModule, "verifyAuthToken").mockResolvedValue({
      uid: "owner_1",
      email: "owner@example.com",
      decodedToken: {} as any,
    });
    vi.spyOn(permModule, "getWorkspaceMemberRole").mockResolvedValue("owner");
    vi.spyOn(auditModule, "logAuditEvent").mockResolvedValue("evt_role");
    const publishSpy = vi
      .spyOn(eventsModule, "publishWorkspaceEvent")
      .mockResolvedValue(Date.now());

    const req = new NextRequest("http://localhost:3000/api/workspaces/ws_1/members/user_2", {
      method: "PATCH",
      headers: { authorization: "Bearer owner_tok", "content-type": "application/json" },
      body: JSON.stringify({ role: "viewer" }),
    });

    const res = await updateMemberRole(req, {
      params: Promise.resolve({ workspaceId: "ws_1", uid: "user_2" }),
    });
    expect(res.status).toBe(200);

    expect(db.store.get("workspaces/ws_1/members/user_2").role).toBe("viewer");
    expect(db.store.get("users/user_2/workspaceMemberships/ws_1").role).toBe("viewer");
    expect(db.store.get("workspaces/ws_1/shares/share_1").invitedRecipients[0].permission).toBe(
      "viewer"
    );
    expect(db.store.get("workspaces/ws_1/sharedCollaborators/user_2").role).toBe("viewer");
    expect(publishSpy).toHaveBeenCalledWith(
      "ws_1",
      expect.objectContaining({ type: "share:updated", actorUid: "owner_1" })
    );
  });
});
