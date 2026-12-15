import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { z } from "zod";
import { getAdminDb } from "@/lib/firebase/admin";
import { verifyAuthToken } from "@/lib/auth/verify-id-token";
import { verifyShareAccess } from "@/lib/shares/share-auth";
import { publishWorkspaceEvent } from "@/lib/realtime/workspace-events";
import { logAuditEvent } from "@/lib/audit/audit-logger";
import { hasR2Config } from "@/lib/env";
import { deleteR2Object } from "@/lib/r2/signed-urls";

interface RouteParams {
  params: Promise<{
    token: string;
  }>;
}

const batchMutationSchema = z.object({
  action: z.enum(["pin", "unpin", "delete", "calendarDate"]),
  itemIds: z.array(z.string().min(1)).min(1).max(100),
  calendarDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable()
    .optional(),
});

/**
 * POST /api/public/shares/[token]/items/batch
 * Executes bulk item actions (pin, unpin, delete, calendarDate) on a shared workspace.
 * Requires "editor" effective permission on the share link.
 */
export async function POST(req: NextRequest, { params }: RouteParams) {
  try {
    const { token } = await params;

    const authHeader = req.headers.get("authorization");
    let reqUserUid: string | null = null;
    let reqUserEmail: string | null = null;
    let reqUserDisplayName: string | null = null;
    let reqUserAvatarUrl: string | null = null;

    if (authHeader) {
      const user = await verifyAuthToken(authHeader);
      if (user) {
        reqUserUid = user.uid;
        reqUserEmail = user.email || null;
        reqUserDisplayName = user.displayName || user.email?.split("@")[0] || null;
        reqUserAvatarUrl = user.decodedToken.picture || null;
      }
    }

    const authResult = await verifyShareAccess({
      token,
      reqUserUid,
      reqUserEmail,
      requiredPermission: "editor",
    });

    if (!authResult.authorized) {
      return NextResponse.json(
        {
          error: authResult.error,
          requiresAuth: authResult.requiresAuth || false,
        },
        { status: authResult.status }
      );
    }

    const body = await req.json().catch(() => ({}));
    const parseResult = batchMutationSchema.safeParse(body);

    if (!parseResult.success) {
      return NextResponse.json(
        {
          error: "Validation failed",
          details: parseResult.error.flatten().fieldErrors,
        },
        { status: 400 }
      );
    }

    const { action, itemIds, calendarDate } = parseResult.data;
    const { workspaceId, shareRef, shareData, shareId } = authResult;

    let uniqueIds = Array.from(new Set(itemIds));
    if (shareData.scope === "selected_items" || shareData.scope === "item") {
      const allowedSet = new Set(shareData.itemIds || []);
      uniqueIds = uniqueIds.filter((id) => allowedSet.has(id));
      if (uniqueIds.length === 0) {
        return NextResponse.json(
          { error: "Items are not included in this share link" },
          { status: 403 }
        );
      }
    }

    const adminDb = getAdminDb();
    const itemsCol = adminDb
      .collection("workspaces")
      .doc(workspaceId)
      .collection("items");

    const now = FieldValue.serverTimestamp();
    const editorName = reqUserDisplayName || "Shared Collaborator";
    const editorAvatar = reqUserAvatarUrl || null;

    const snaps = await Promise.all(uniqueIds.map((id) => itemsCol.doc(id).get()));
    const batch = adminDb.batch();
    const objectKeysToDelete: string[] = [];
    const deletedIds: string[] = [];
    let affectedCount = 0;

    for (const snap of snaps) {
      if (!snap.exists) continue;
      affectedCount++;

      if (action === "delete") {
        const data = snap.data();
        const objectKey = data?.objectKey || data?.r2ObjectKey;
        if (typeof objectKey === "string" && objectKey.length > 0) {
          objectKeysToDelete.push(objectKey);
        }
        deletedIds.push(snap.id);
        batch.delete(snap.ref);
      } else {
        const updates: Record<string, any> = {
          updatedAt: now,
          updatedByUid: reqUserUid || null,
          updatedByDisplayName: editorName,
          updatedByAvatarUrl: editorAvatar,
        };
        if (action === "pin") updates.isPinned = true;
        if (action === "unpin") updates.isPinned = false;
        if (action === "calendarDate") updates.calendarDate = calendarDate ?? null;

        batch.update(snap.ref, updates);
      }
    }

    if (affectedCount > 0) {
      await batch.commit();

      if (
        action === "delete" &&
        deletedIds.length > 0 &&
        (shareData.scope === "selected_items" || shareData.scope === "item")
      ) {
        await shareRef.update({
          itemIds: FieldValue.arrayRemove(...deletedIds),
        });
      }

      await publishWorkspaceEvent(workspaceId, {
        type: "items:batch",
        itemIds: uniqueIds,
        actorUid: reqUserUid || undefined,
      });

      const actorId = reqUserUid || `shared_editor_${shareId.slice(0, 8)}`;
      await logAuditEvent(adminDb, {
        workspaceId,
        actorUid: actorId,
        action: action === "delete" ? "SHARE_ITEM_DELETED" : "SHARE_ITEM_UPDATED",
        metadata: {
          shareId,
          batchAction: action,
          affectedCount,
        },
      });
    }

    if (objectKeysToDelete.length > 0 && hasR2Config()) {
      Promise.allSettled(
        objectKeysToDelete.map((objectKey) => deleteR2Object({ objectKey }))
      ).catch(() => {});
    }

    return NextResponse.json(
      { success: true, action, affectedCount },
      { status: 200 }
    );
  } catch (error) {
    console.error("[SyncShelf Public Shares Batch API] Error:", error);
    return NextResponse.json(
      { error: "Internal server error processing batch action" },
      { status: 500 }
    );
  }
}
