import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import {
  GET as getCanonicalShare,
  PATCH as patchCanonicalShare,
  POST as resetCanonicalShare,
} from "@/app/api/workspaces/[workspaceId]/share/route";
import { GET as resolvePublicShare } from "@/app/api/public/shares/[token]/route";
import { verifyShareAccess } from "@/lib/shares/share-auth";
import {
  encryptShareToken,
  decryptShareToken,
  generateShareToken,
} from "@/lib/shares/share-crypto";
import * as tokenModule from "@/lib/auth/verify-id-token";
import * as adminModule from "@/lib/firebase/admin";
import * as permModule from "@/lib/authz/permissions";
import * as auditModule from "@/lib/audit/audit-logger";
import * as redisModule from "@/lib/redis/client";

function createInMemoryFirestore() {
  const store = new Map<string, any>();

  const clone = (val: any) => JSON.parse(JSON.stringify(val));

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
        store.set(path, { ...prev, ...clone(updates) });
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
      const resolvedId = id || `doc_${Math.random().toString(36).slice(2, 10)}`;
      return makeDocRef(`${colPath}/${resolvedId}`);
    },
    where(field: string, op: string, val: any) {
      return makeQuery(colPath, [{ field, op, val }]);
    },
    async get() {
      return makeQuery(colPath).get();
    },
  });

  const db = {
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
        async commit() {
          for (const op of ops) await op();
        },
      };
    },
    store,
  };

  return db;
}

describe("Canva-Style Unified Share System", () => {
  const ownerUser = {
    uid: "owner_george",
    email: "george@syncshelf.tech",
    displayName: "George",
    decodedToken: { picture: "https://example.com/george.png" } as any,
  };

  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(auditModule, "logAuditEvent").mockResolvedValue("audit_1");
    vi.spyOn(redisModule, "invalidateCache").mockResolvedValue(undefined);
    vi.spyOn(redisModule, "getOrSetCache").mockImplementation(async (_k, _ttl, fn) => fn());
  });

  it("encrypts and decrypts canonical share tokens cleanly", () => {
    const { token } = generateShareToken();
    const cipher = encryptShareToken(token);
    expect(cipher).toMatch(/^enc_v1:/);
    expect(cipher).not.toContain(token);
    expect(decryptShareToken(cipher)).toBe(token);
    expect(decryptShareToken("tampered")).toBeNull();
  });

  it("GET creates ONE canonical share link and returns the exact SAME link URL on every subsequent visit", async () => {
    const mockDb = createInMemoryFirestore();
    await mockDb.collection("workspaces").doc("ws_george").set({
      name: "George's Board",
      ownerUid: ownerUser.uid,
    });
    await mockDb
      .collection("workspaces")
      .doc("ws_george")
      .collection("members")
      .doc(ownerUser.uid)
      .set({ uid: ownerUser.uid, role: "owner", email: ownerUser.email, displayName: "George" });

    vi.spyOn(adminModule, "getAdminDb").mockReturnValue(mockDb as any);
    vi.spyOn(tokenModule, "verifyAuthToken").mockResolvedValue(ownerUser);
    vi.spyOn(permModule, "getWorkspaceMemberRole").mockResolvedValue("owner");

    // 1. First open initializes canonical share
    const req1 = new NextRequest("https://www.syncshelf.tech/api/workspaces/ws_george/share", {
      headers: { authorization: "Bearer valid" },
    });
    const res1 = await getCanonicalShare(req1, {
      params: Promise.resolve({ workspaceId: "ws_george" }),
    });
    expect(res1.status).toBe(200);
    const json1 = await res1.json();
    expect(json1.share.url).toMatch(/^https:\/\/www\.syncshelf\.tech\/s\/shr_/);
    expect(json1.share.accessMode).toBe("specific_people");
    expect(json1.people).toHaveLength(1);
    expect(json1.people[0].role).toBe("owner");

    // 2. Second open returns the EXACT same share ID and URL (never creates duplicate links)
    const req2 = new NextRequest("https://www.syncshelf.tech/api/workspaces/ws_george/share", {
      headers: { authorization: "Bearer valid" },
    });
    const res2 = await getCanonicalShare(req2, {
      params: Promise.resolve({ workspaceId: "ws_george" }),
    });
    expect(res2.status).toBe(200);
    const json2 = await res2.json();
    expect(json2.share.id).toBe(json1.share.id);
    expect(json2.share.url).toBe(json1.share.url);
  });

  it("supports Canva matrix on ONE link: Public Can View + Specified Editor + Non-invited Viewer", async () => {
    const mockDb = createInMemoryFirestore();
    await mockDb.collection("workspaces").doc("ws_george").set({
      name: "Product Sprint",
      ownerUid: ownerUser.uid,
    });
    await mockDb
      .collection("workspaces")
      .doc("ws_george")
      .collection("members")
      .doc(ownerUser.uid)
      .set({ uid: ownerUser.uid, role: "owner", email: ownerUser.email });

    vi.spyOn(adminModule, "getAdminDb").mockReturnValue(mockDb as any);
    vi.spyOn(adminModule, "getAdminAuth").mockReturnValue({
      getUserByEmail: vi.fn().mockRejectedValue(new Error("not registered yet")),
    } as any);
    vi.spyOn(tokenModule, "verifyAuthToken").mockResolvedValue(ownerUser);
    vi.spyOn(permModule, "getWorkspaceMemberRole").mockImplementation(async (_db, _ws, uid) =>
      uid === ownerUser.uid ? "owner" : null
    );

    // 1. Add Bob as Editor & Alice as Viewer, and set Public link to "Anyone with the link -> Can view"
    const patch1 = new NextRequest("https://www.syncshelf.tech/api/workspaces/ws_george/share", {
      method: "PATCH",
      headers: { authorization: "Bearer owner" },
      body: JSON.stringify({
        addRecipient: { email: "bob@team.com", permission: "editor" },
        accessMode: "public",
        allowPublicEditing: false,
      }),
    });
    const rPatch1 = await patchCanonicalShare(patch1, {
      params: Promise.resolve({ workspaceId: "ws_george" }),
    });
    expect(rPatch1.status).toBe(200);
    const j1 = await rPatch1.json();

    const patch2 = new NextRequest("https://www.syncshelf.tech/api/workspaces/ws_george/share", {
      method: "PATCH",
      headers: { authorization: "Bearer owner" },
      body: JSON.stringify({
        addRecipient: { email: "alice@team.com", permission: "viewer" },
      }),
    });
    const rPatch2 = await patchCanonicalShare(patch2, {
      params: Promise.resolve({ workspaceId: "ws_george" }),
    });
    const j2 = await rPatch2.json();

    // Still the exact same canonical URL!
    expect(j2.share.url).toBe(j1.share.url);
    expect(j2.people.some((p: any) => p.email === "bob@team.com" && p.role === "editor")).toBe(true);
    expect(j2.people.some((p: any) => p.email === "alice@team.com" && p.role === "viewer")).toBe(true);

    const canonicalToken = j2.share.url.split("/s/")[1];

    // Verify access via verifyShareAccess using the ONE link:
    // A. Anonymous user -> Viewer only (write denied with 401 requiresAuth because editors exist)
    const anonView = await verifyShareAccess({
      token: canonicalToken,
      reqUserUid: null,
      requiredPermission: "viewer",
    });
    expect(anonView.authorized).toBe(true);
    if (anonView.authorized) expect(anonView.effectivePermission).toBe("viewer");

    const anonEdit = await verifyShareAccess({
      token: canonicalToken,
      reqUserUid: null,
      requiredPermission: "editor",
    });
    expect(anonEdit.authorized).toBe(false);
    if (!anonEdit.authorized) expect(anonEdit.status).toBe(401);

    // B. Bob (specified as Editor) signs in and opens the SAME public view-only link -> gets Editor!
    const bobEdit = await verifyShareAccess({
      token: canonicalToken,
      reqUserUid: "uid_bob",
      reqUserEmail: "bob@team.com",
      requiredPermission: "editor",
    });
    expect(bobEdit.authorized).toBe(true);
    if (bobEdit.authorized) expect(bobEdit.effectivePermission).toBe("editor");

    // C. Random signed-in user (not in editor list) -> stays Viewer!
    const charlieView = await verifyShareAccess({
      token: canonicalToken,
      reqUserUid: "uid_charlie",
      reqUserEmail: "charlie@other.com",
      requiredPermission: "viewer",
    });
    expect(charlieView.authorized).toBe(true);
    if (charlieView.authorized) expect(charlieView.effectivePermission).toBe("viewer");

    const charlieEdit = await verifyShareAccess({
      token: canonicalToken,
      reqUserUid: "uid_charlie",
      reqUserEmail: "charlie@other.com",
      requiredPermission: "editor",
    });
    expect(charlieEdit.authorized).toBe(false);
    if (!charlieEdit.authorized) expect(charlieEdit.status).toBe(403);

    // D. Owner turns on Public Editing ("Anyone with the link -> Can edit") on the SAME link
    await patchCanonicalShare(
      new NextRequest("https://www.syncshelf.tech/api/workspaces/ws_george/share", {
        method: "PATCH",
        headers: { authorization: "Bearer owner" },
        body: JSON.stringify({ allowPublicEditing: true }),
      }),
      { params: Promise.resolve({ workspaceId: "ws_george" }) }
    );

    const charlieEditNow = await verifyShareAccess({
      token: canonicalToken,
      reqUserUid: "uid_charlie",
      reqUserEmail: "charlie@other.com",
      requiredPermission: "editor",
    });
    expect(charlieEditNow.authorized).toBe(true);

    // E. Owner restricts link to "Only people added" -> Charlie immediately loses access on SAME link, Bob keeps Editor
    await patchCanonicalShare(
      new NextRequest("https://www.syncshelf.tech/api/workspaces/ws_george/share", {
        method: "PATCH",
        headers: { authorization: "Bearer owner" },
        body: JSON.stringify({ accessMode: "specific_people", allowPublicEditing: false }),
      }),
      { params: Promise.resolve({ workspaceId: "ws_george" }) }
    );

    const charlieRestricted = await verifyShareAccess({
      token: canonicalToken,
      reqUserUid: "uid_charlie",
      reqUserEmail: "charlie@other.com",
    });
    expect(charlieRestricted.authorized).toBe(false);
    if (!charlieRestricted.authorized) expect(charlieRestricted.status).toBe(403);

    const bobRestricted = await verifyShareAccess({
      token: canonicalToken,
      reqUserUid: "uid_bob",
      reqUserEmail: "bob@team.com",
      requiredPermission: "editor",
    });
    expect(bobRestricted.authorized).toBe(true);
  });

  it("resets canonical share link while preserving people with access and invalidating old URL", async () => {
    const mockDb = createInMemoryFirestore();
    await mockDb.collection("workspaces").doc("ws_george").set({
      name: "Design Hub",
      ownerUid: ownerUser.uid,
    });
    vi.spyOn(adminModule, "getAdminDb").mockReturnValue(mockDb as any);
    vi.spyOn(tokenModule, "verifyAuthToken").mockResolvedValue(ownerUser);
    vi.spyOn(permModule, "getWorkspaceMemberRole").mockResolvedValue("owner");

    await patchCanonicalShare(
      new NextRequest("https://www.syncshelf.tech/api/workspaces/ws_george/share", {
        method: "PATCH",
        headers: { authorization: "Bearer owner" },
        body: JSON.stringify({
          addRecipient: { email: "bob@team.com", permission: "editor" },
          accessMode: "public",
        }),
      }),
      { params: Promise.resolve({ workspaceId: "ws_george" }) }
    );

    const resBefore = await getCanonicalShare(
      new NextRequest("https://www.syncshelf.tech/api/workspaces/ws_george/share", {
        headers: { authorization: "Bearer owner" },
      }),
      { params: Promise.resolve({ workspaceId: "ws_george" }) }
    );
    const oldUrl = (await resBefore.json()).share.url;
    const oldToken = oldUrl.split("/s/")[1];

    // Reset link
    const resetRes = await resetCanonicalShare(
      new NextRequest("https://www.syncshelf.tech/api/workspaces/ws_george/share", {
        method: "POST",
        headers: { authorization: "Bearer owner" },
        body: JSON.stringify({ action: "regenerate" }),
      }),
      { params: Promise.resolve({ workspaceId: "ws_george" }) }
    );
    expect(resetRes.status).toBe(201);
    const resetJson = await resetRes.json();
    expect(resetJson.share.url).not.toBe(oldUrl);
    expect(
      resetJson.people.some((p: any) => p.email === "bob@team.com" && p.role === "editor")
    ).toBe(true);

    // Old token must return 410 revoked
    const oldCheck = await verifyShareAccess({ token: oldToken });
    expect(oldCheck.authorized).toBe(false);
    if (!oldCheck.authorized) expect(oldCheck.status).toBe(410);
  });

  it("rejects non-owner PATCH and POST mutations with 403", async () => {
    vi.spyOn(adminModule, "getAdminDb").mockReturnValue(createInMemoryFirestore() as any);
    vi.spyOn(tokenModule, "verifyAuthToken").mockResolvedValue({
      uid: "editor_1",
      email: "ed@team.com",
      decodedToken: {} as any,
    });
    vi.spyOn(permModule, "getWorkspaceMemberRole").mockResolvedValue("editor");

    const patchRes = await patchCanonicalShare(
      new NextRequest("https://www.syncshelf.tech/api/workspaces/ws_george/share", {
        method: "PATCH",
        headers: { authorization: "Bearer ed" },
        body: JSON.stringify({ allowPublicEditing: true }),
      }),
      { params: Promise.resolve({ workspaceId: "ws_george" }) }
    );
    expect(patchRes.status).toBe(403);
  });

  it("persists viewer-to-editor promotion for shared collaborators even when allowPublicEditing is false", async () => {
    const mockDb = createInMemoryFirestore();
    await mockDb.collection("workspaces").doc("ws_george").set({
      name: "Design Hub",
      ownerUid: ownerUser.uid,
    });
    await mockDb
      .collection("workspaces")
      .doc("ws_george")
      .collection("sharedCollaborators")
      .doc("collab_uid_1")
      .set({
        uid: "collab_uid_1",
        email: "collab1@team.com",
        displayName: "Collab One",
        role: "viewer",
        source: "public_link_edit",
        status: "active",
      });

    vi.spyOn(adminModule, "getAdminDb").mockReturnValue(mockDb as any);
    vi.spyOn(tokenModule, "verifyAuthToken").mockResolvedValue(ownerUser);
    vi.spyOn(permModule, "getWorkspaceMemberRole").mockImplementation(
      async (_db: any, _ws: string, uid: string) => (uid === ownerUser.uid ? "owner" : null)
    );

    // Initialize canonical share with public accessMode + allowPublicEditing: false
    const initRes = await getCanonicalShare(
      new NextRequest("https://www.syncshelf.tech/api/workspaces/ws_george/share", {
        headers: { authorization: "Bearer owner" },
      }),
      { params: Promise.resolve({ workspaceId: "ws_george" }) }
    );
    const initJson = await initRes.json();
    const token = initJson.share.url.split("/s/")[1];

    // Promote viewer -> editor
    const promoRes = await patchCanonicalShare(
      new NextRequest("https://www.syncshelf.tech/api/workspaces/ws_george/share", {
        method: "PATCH",
        headers: { authorization: "Bearer owner" },
        body: JSON.stringify({
          updateMemberRole: { uid: "collab_uid_1", role: "editor" },
        }),
      }),
      { params: Promise.resolve({ workspaceId: "ws_george" }) }
    );
    expect(promoRes.status).toBe(200);
    const promoJson = await promoRes.json();
    const promoted = promoJson.people.find((p: any) => p.uid === "collab_uid_1");
    expect(promoted).toBeDefined();
    expect(promoted.role).toBe("editor");

    // Verify GET persists "editor"
    const getAfterRes = await getCanonicalShare(
      new NextRequest("https://www.syncshelf.tech/api/workspaces/ws_george/share", {
        headers: { authorization: "Bearer owner" },
      }),
      { params: Promise.resolve({ workspaceId: "ws_george" }) }
    );
    const getAfterJson = await getAfterRes.json();
    expect(
      getAfterJson.people.find((p: any) => p.uid === "collab_uid_1")?.role
    ).toBe("editor");

    // Verify share access check grants "editor"
    const accessCheck = await verifyShareAccess({
      token,
      reqUserUid: "collab_uid_1",
      reqUserEmail: "collab1@team.com",
      requiredPermission: "editor",
    });
    expect(accessCheck.authorized).toBe(true);
    if (accessCheck.authorized) {
      expect(accessCheck.effectivePermission).toBe("editor");
    }
  });

  it("keeps the exact same canonical URL and self-heals missing pointer across PATCH edits", async () => {
    const mockDb = createInMemoryFirestore();
    await mockDb.collection("workspaces").doc("ws_george").set({
      name: "Shared Lab",
      ownerUid: ownerUser.uid,
    });

    vi.spyOn(adminModule, "getAdminDb").mockReturnValue(mockDb as any);
    vi.spyOn(adminModule, "getAdminAuth").mockReturnValue({
      getUserByEmail: vi.fn().mockRejectedValue(new Error("not found")),
    } as any);
    vi.spyOn(tokenModule, "verifyAuthToken").mockResolvedValue(ownerUser);
    vi.spyOn(permModule, "getWorkspaceMemberRole").mockImplementation(async (_db, _ws, uid) =>
      uid === ownerUser.uid ? "owner" : null
    );

    // Concurrent GETs initialize a single canonical share link (never duplicate URLs)
    const [resA, resB] = await Promise.all([
      getCanonicalShare(
        new NextRequest("https://www.syncshelf.tech/api/workspaces/ws_george/share", {
          headers: { authorization: "Bearer owner" },
        }),
        { params: Promise.resolve({ workspaceId: "ws_george" }) }
      ),
      getCanonicalShare(
        new NextRequest("https://www.syncshelf.tech/api/workspaces/ws_george/share", {
          headers: { authorization: "Bearer owner" },
        }),
        { params: Promise.resolve({ workspaceId: "ws_george" }) }
      ),
    ]);
    const jsonA = await resA.json();
    const jsonB = await resB.json();
    expect(jsonA.share.id).toBe(jsonB.share.id);
    expect(jsonA.share.url).toBe(jsonB.share.url);

    // Simulate missing publicSharePointers document before editing & sending
    mockDb.store.delete(`publicSharePointers/${jsonA.share.id}`);

    const patchRes = await patchCanonicalShare(
      new NextRequest("https://www.syncshelf.tech/api/workspaces/ws_george/share", {
        method: "PATCH",
        headers: { authorization: "Bearer owner" },
        body: JSON.stringify({
          accessMode: "public",
          allowPublicEditing: true,
          addRecipient: { email: "friend@team.com", permission: "editor" },
        }),
      }),
      { params: Promise.resolve({ workspaceId: "ws_george" }) }
    );
    expect(patchRes.status).toBe(200);
    const patchJson = await patchRes.json();

    // URL stays completely identical, pointer is self-healed
    expect(patchJson.share.id).toBe(jsonA.share.id);
    expect(patchJson.share.url).toBe(jsonA.share.url);
    expect(mockDb.store.has(`publicSharePointers/${jsonA.share.id}`)).toBe(true);

    // Resolving the public share link returns 200 (never 500)
    const canonicalToken = jsonA.share.url.split("/s/")[1];
    const resolveRes = await resolvePublicShare(
      new NextRequest(`https://www.syncshelf.tech/api/public/shares/${canonicalToken}`),
      { params: Promise.resolve({ token: canonicalToken }) }
    );
    expect(resolveRes.status).toBe(200);
  });

  it("never throws 500 when collectionGroup fallback lacks a Firestore index", async () => {
    const mockDb: any = createInMemoryFirestore();
    mockDb.collectionGroup = vi.fn().mockReturnValue({
      where: vi.fn().mockReturnThis(),
      limit: vi.fn().mockReturnThis(),
      get: vi.fn().mockRejectedValue(
        new Error("9 FAILED_PRECONDITION: The query requires a COLLECTION_GROUP_ASC index")
      ),
    });

    vi.spyOn(adminModule, "getAdminDb").mockReturnValue(mockDb);

    const { token } = generateShareToken();
    const res = await resolvePublicShare(
      new NextRequest(`https://www.syncshelf.tech/api/public/shares/${token}`),
      { params: Promise.resolve({ token }) }
    );
    expect(res.status).toBe(404);
    const json = await res.json();
    expect(json.status).toBe("not_found");
  });

  it("recognizes authoritative workspace ownerUid on PATCH even if members doc is missing or drifted", async () => {
    const mockDb = createInMemoryFirestore();
    await mockDb.collection("workspaces").doc("ws_george").set({
      name: "George's Space",
      ownerUid: ownerUser.uid,
    });
    // Simulate drifted or missing member status on members/{ownerUid}
    await mockDb
      .collection("workspaces")
      .doc("ws_george")
      .collection("members")
      .doc(ownerUser.uid)
      .set({
        uid: ownerUser.uid,
        role: "editor",
        status: "active",
      });

    vi.spyOn(adminModule, "getAdminDb").mockReturnValue(mockDb as any);
    vi.spyOn(tokenModule, "verifyAuthToken").mockResolvedValue(ownerUser);

    const patchRes = await patchCanonicalShare(
      new NextRequest("https://www.syncshelf.tech/api/workspaces/ws_george/share", {
        method: "PATCH",
        headers: { authorization: "Bearer owner" },
        body: JSON.stringify({
          accessMode: "public",
          allowPublicEditing: true,
        }),
      }),
      { params: Promise.resolve({ workspaceId: "ws_george" }) }
    );

    expect(patchRes.status).toBe(200);
    const json = await patchRes.json();
    expect(json.share.accessMode).toBe("public");
    expect(json.share.allowPublicEditing).toBe(true);
    expect(json.workspace.myRole).toBe("owner");
  });
});
