import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { z } from "zod";
import { getAdminDb } from "@/lib/firebase/admin";
import { verifyAuthToken } from "@/lib/auth/verify-id-token";
import {
  canEditItem,
  canDeleteItem,
  getWorkspaceMemberRole,
} from "@/lib/authz/permissions";
import { publishWorkspaceEvent } from "@/lib/realtime/workspace-events";
import { hasR2Config } from "@/lib/env";
import { deleteR2Object } from "@/lib/r2/signed-urls";

interface RouteParams {
  params: Promise<{
    workspaceId: string;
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
 * POST /api/workspaces/[workspaceId]/items/batch
 * Executes bulk item actions (pin, unpin, delete, calendarDate) in a SINGLE
 * Firestore WriteBatch & Vercel function invocation instead of N separate HTTP requests.
 */
export async function POST(req: NextRequest, { params }: RouteParams) {
  try {
    const { workspaceId } = await params;
    const authHeader = req.headers.get("authorization");
    const user = await verifyAuthToken(authHeader);

    if (!user) {
      return NextResponse.json(
        { error: "Unauthorized: Invalid or missing authentication token" },
        { status: 401 }
      );
    }

    const adminDb = getAdminDb();
    const role = await getWorkspaceMemberRole(adminDb, workspaceId, user.uid);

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

    if (action === "delete") {
      if (!canDeleteItem(role)) {
        return NextResponse.json(
          { error: "Forbidden: You do not have permission to delete items" },
          { status: 403 }
        );
      }
    } else if (!canEditItem(role)) {
      return NextResponse.json(
        { error: "Forbidden: Viewers cannot modify items" },
        { status: 403 }
      );
    }

    const uniqueIds = Array.from(new Set(itemIds));
    const itemsCol = adminDb
      .collection("workspaces")
      .doc(workspaceId)
      .collection("items");

    const now = FieldValue.serverTimestamp();
    const editorName = user.displayName || user.email?.split("@")[0] || "Team Member";
    const editorAvatar = (user.decodedToken?.picture as string) || null;

    const snaps = await Promise.all(uniqueIds.map((id) => itemsCol.doc(id).get()));
    const batch = adminDb.batch();
    const objectKeysToDelete: string[] = [];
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
        batch.delete(snap.ref);
      } else {
        const updates: Record<string, any> = {
          updatedAt: now,
          updatedByUid: user.uid,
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
      await publishWorkspaceEvent(workspaceId, {
        type: "items:batch",
        itemIds: uniqueIds,
        actorUid: user.uid,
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
    console.error("[SyncShelf Items Batch API] Error:", error);
    return NextResponse.json(
      { error: "Internal server error processing batch action" },
      { status: 500 }
    );
  }
}
