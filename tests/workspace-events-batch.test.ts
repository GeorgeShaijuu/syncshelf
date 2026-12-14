import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import {
  publishWorkspaceEvent,
  getWorkspaceEventVersion,
} from "@/lib/realtime/workspace-events";
import { POST as batchItemsHandler } from "@/app/api/workspaces/[workspaceId]/items/batch/route";
import { GET as shareEventsCheckHandler } from "@/app/api/public/shares/[token]/events/route";
import * as tokenModule from "@/lib/auth/verify-id-token";
import * as adminModule from "@/lib/firebase/admin";
import * as permModule from "@/lib/authz/permissions";
import * as shareAuthModule from "@/lib/shares/share-auth";
import * as redisModule from "@/lib/redis/client";

describe("Performance Optimization — Workspace Events, Coalesced Webhooks & Batch Mutations", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(redisModule, "getRedisClient").mockReturnValue(null);
  });

  it("publishes monotonic workspace event version for fast catch-up without Firestore reads", async () => {
    const version = await publishWorkspaceEvent("ws_perf_1", {
      type: "item:created",
      itemId: "item_1",
      timestamp: 1700000100000,
    });

    expect(version).toBe(1700000100000);
    const state = await getWorkspaceEventVersion("ws_perf_1");
    expect(state?.version).toBe(1700000100000);
    expect(state?.lastEventType).toBe("item:created");
  });

  it("GET /api/public/shares/[token]/events returns changed=false when client is already up to date", async () => {
    await publishWorkspaceEvent("ws_perf_2", {
      type: "item:updated",
      itemId: "item_9",
      timestamp: 1700000200000,
    });

    vi.spyOn(tokenModule, "verifyAuthToken").mockResolvedValue(null);
    vi.spyOn(shareAuthModule, "verifyShareAccess").mockResolvedValue({
      authorized: true,
      workspaceId: "ws_perf_2",
      shareId: "shr_1",
      shareData: { scope: "workspace" } as any,
      workspaceData: { name: "Perf" },
      shareRef: {} as any,
      effectivePermission: "viewer",
      isWorkspaceMember: false,
      memberRole: null,
    });

    const reqSame = new NextRequest(
      "https://www.syncshelf.tech/api/public/shares/tok_1/events?since=1700000200000"
    );
    const resSame = await shareEventsCheckHandler(reqSame, {
      params: Promise.resolve({ token: "tok_1" }),
    });
    expect(resSame.status).toBe(200);
    const jsonSame = await resSame.json();
    expect(jsonSame.changed).toBe(false);

    const reqOlder = new NextRequest(
      "https://www.syncshelf.tech/api/public/shares/tok_1/events?since=1700000100000"
    );
    const resOlder = await shareEventsCheckHandler(reqOlder, {
      params: Promise.resolve({ token: "tok_1" }),
    });
    const jsonOlder = await resOlder.json();
    expect(jsonOlder.changed).toBe(true);
    expect(jsonOlder.version).toBe(1700000200000);
  });

  it("POST /api/workspaces/[workspaceId]/items/batch executes bulk pin in a single WriteBatch & single invocation", async () => {
    vi.spyOn(tokenModule, "verifyAuthToken").mockResolvedValue({
      uid: "owner_1",
      email: "owner@syncshelf.tech",
      displayName: "George",
      decodedToken: {} as any,
    });
    vi.spyOn(permModule, "getWorkspaceMemberRole").mockResolvedValue("owner");

    const batchUpdates: Array<{ id: string; updates: any }> = [];
    const batchCommit = vi.fn().mockResolvedValue(undefined);
    const mockDb = {
      collection: vi.fn().mockReturnValue({
        doc: vi.fn().mockReturnValue({
          collection: vi.fn().mockReturnValue({
            doc: vi.fn().mockImplementation((id: string) => ({
              id,
              get: vi.fn().mockResolvedValue({
                exists: true,
                id,
                ref: { id },
                data: () => ({ title: `Item ${id}` }),
              }),
            })),
          }),
        }),
      }),
      batch: vi.fn().mockReturnValue({
        update: (ref: any, updates: any) => batchUpdates.push({ id: ref.id, updates }),
        delete: vi.fn(),
        commit: batchCommit,
      }),
    };
    vi.spyOn(adminModule, "getAdminDb").mockReturnValue(mockDb as any);

    const req = new NextRequest("https://www.syncshelf.tech/api/workspaces/ws_1/items/batch", {
      method: "POST",
      headers: { authorization: "Bearer valid" },
      body: JSON.stringify({
        action: "pin",
        itemIds: ["item_1", "item_2", "item_3"],
      }),
    });

    const res = await batchItemsHandler(req, {
      params: Promise.resolve({ workspaceId: "ws_1" }),
    });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.affectedCount).toBe(3);
    expect(batchUpdates).toHaveLength(3);
    expect(batchUpdates[0].updates.isPinned).toBe(true);
    expect(batchCommit).toHaveBeenCalledTimes(1);
  });

  it("POST /api/workspaces/[workspaceId]/items/batch rejects Viewers with 403", async () => {
    vi.spyOn(tokenModule, "verifyAuthToken").mockResolvedValue({
      uid: "viewer_1",
      email: "viewer@syncshelf.tech",
      decodedToken: {} as any,
    });
    vi.spyOn(permModule, "getWorkspaceMemberRole").mockResolvedValue("viewer");
    vi.spyOn(adminModule, "getAdminDb").mockReturnValue({} as any);

    const req = new NextRequest("https://www.syncshelf.tech/api/workspaces/ws_1/items/batch", {
      method: "POST",
      headers: { authorization: "Bearer valid" },
      body: JSON.stringify({ action: "delete", itemIds: ["item_1"] }),
    });

    const res = await batchItemsHandler(req, {
      params: Promise.resolve({ workspaceId: "ws_1" }),
    });
    expect(res.status).toBe(403);
  });
});
