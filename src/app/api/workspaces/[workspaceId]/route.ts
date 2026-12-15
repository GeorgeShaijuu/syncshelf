import { NextRequest, NextResponse } from "next/server";
import { FieldValue, Timestamp } from "firebase-admin/firestore";
import { getAdminAuth, getAdminDb } from "@/lib/firebase/admin";
import { verifyAuthToken } from "@/lib/auth/verify-id-token";
import { canViewWorkspace, getWorkspaceMemberRole } from "@/lib/authz/permissions";
import {
  updateWorkspaceSchema,
  normalizeWorkspaceSettings,
} from "@/lib/validation/workspace";
import { logAuditEvent } from "@/lib/audit/audit-logger";
import { toDateSafe } from "@/lib/validation/share";
import { hasR2Config } from "@/lib/env";
import { publishWorkspaceEvent } from "@/lib/realtime/workspace-events";

interface RouteParams {
  params: Promise<{
    workspaceId: string;
  }>;
}

/**
 * GET /api/workspaces/[workspaceId]
 * Fetches workspace settings, storage configuration status, and member overview.
 * Accessible to all active members; administrative details tailored by role.
 */
export async function GET(req: NextRequest, { params }: RouteParams) {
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

    if (!canViewWorkspace(role)) {
      return NextResponse.json(
        { error: "Forbidden: You are not an active member of this workspace" },
        { status: 403 }
      );
    }

    const wsDoc = await adminDb.collection("workspaces").doc(workspaceId).get();
    if (!wsDoc.exists) {
      return NextResponse.json(
        { error: "Workspace not found" },
        { status: 404 }
      );
    }

    const wsData = wsDoc.data()!;
    const isOwner = role === "owner";
    const normalizedSettings = normalizeWorkspaceSettings(wsData.settings);

    // Resolve human-readable Workspace Owner Name (never force UI to show raw UID)
    let ownerDisplayName: string =
      (typeof wsData.ownerDisplayName === "string" && wsData.ownerDisplayName.trim()) ||
      "";
    if (!ownerDisplayName && isOwner) {
      ownerDisplayName =
        user.displayName || user.email?.split("@")[0] || "Workspace Owner";
    }
    if (!ownerDisplayName && wsData.ownerUid) {
      try {
        const ownerRecord = await getAdminAuth().getUser(wsData.ownerUid);
        ownerDisplayName =
          ownerRecord.displayName ||
          ownerRecord.email?.split("@")[0] ||
          "Workspace Owner";
      } catch {
        ownerDisplayName = "Workspace Owner";
      }
    }
    if (!ownerDisplayName) {
      ownerDisplayName = "Workspace Owner";
    }

    // Server-side R2 configuration check (never exposes keys or secrets)
    const r2Ready = hasR2Config();
    const maxUploadSizeBytes = normalizedSettings.maxUploadSizeMb * 1024 * 1024;

    const createdAtDate = toDateSafe(wsData.createdAt);
    const updatedAtDate = toDateSafe(wsData.updatedAt || wsData.createdAt);

    return NextResponse.json({
      id: workspaceId,
      name: wsData.name || "Workspace",
      ownerUid: wsData.ownerUid,
      ownerDisplayName,
      memberCount: wsData.memberCount || 1,
      role,
      isOwner,
      settings: normalizedSettings,
      createdAt: createdAtDate.toISOString(),
      updatedAt: updatedAtDate.toISOString(),
      storage: {
        isConfigured: r2Ready,
        provider: "Cloudflare R2 (Private S3 API)",
        bucketName: r2Ready ? "Configured & Active" : "Not Configured",
        maxUploadSizeMb: normalizedSettings.maxUploadSizeMb,
        maxUploadSizeBytes,
        maxUploadSizeLabel: `${normalizedSettings.maxUploadSizeMb} MB`,
        supportedCategories: [
          "Images (PNG, JPEG, GIF, WebP, SVG)",
          "Audio (MP3, WAV, OGG, WebM, FLAC)",
          "Video (MP4, WebM, QuickTime, MKV)",
          "Documents & Text (PDF, Text, Markdown, CSV, JSON, Office)",
          "Code Snippets & Archives (ZIP, TAR)",
        ],
      },
    });
  } catch (error) {
    console.error("[SyncShelf Workspace API] Error fetching workspace details:", error);
    return NextResponse.json(
      { error: "Internal server error fetching workspace details" },
      { status: 500 }
    );
  }
}

/**
 * PATCH /api/workspaces/[workspaceId]
 * Renames workspace. Strictly Owner-only.
 * Atomically updates workspace document and owner's reverse membership index, with audit logging.
 */
export async function PATCH(req: NextRequest, { params }: RouteParams) {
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

    if (role !== "owner") {
      return NextResponse.json(
        { error: "Forbidden: Only workspace owners can update workspace settings" },
        { status: 403 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const parseResult = updateWorkspaceSchema.safeParse(body);

    if (!parseResult.success) {
      return NextResponse.json(
        {
          error: "Validation failed",
          details: parseResult.error.flatten().fieldErrors,
        },
        { status: 400 }
      );
    }

    const { name: newName, maxUploadSizeMb, disabledTypes } = parseResult.data;
    const wsRef = adminDb.collection("workspaces").doc(workspaceId);
    const ownerMembershipRef = adminDb
      .collection("users")
      .doc(user.uid)
      .collection("workspaceMemberships")
      .doc(workspaceId);

    const updated = await adminDb.runTransaction(async (transaction) => {
      const wsDoc = await transaction.get(wsRef);
      if (!wsDoc.exists) {
        return { notFound: true };
      }

      const currentData = wsDoc.data()!;
      const oldName = currentData.name || "Workspace";
      const currentSettings = normalizeWorkspaceSettings(currentData.settings);
      const nextSettings = normalizeWorkspaceSettings({
        maxUploadSizeMb:
          maxUploadSizeMb !== undefined
            ? maxUploadSizeMb
            : currentSettings.maxUploadSizeMb,
        disabledTypes:
          disabledTypes !== undefined
            ? disabledTypes
            : currentSettings.disabledTypes,
      });
      const now = FieldValue.serverTimestamp();

      const wsUpdates: Record<string, any> = {
        updatedAt: now,
      };
      if (newName !== undefined) {
        wsUpdates.name = newName;
      }
      if (maxUploadSizeMb !== undefined || disabledTypes !== undefined) {
        wsUpdates.settings = {
          ...(currentData.settings || {}),
          maxUploadSizeMb: nextSettings.maxUploadSizeMb,
          disabledTypes: nextSettings.disabledTypes,
        };
      }

      // Update canonical workspace document
      transaction.update(wsRef, wsUpdates);

      // Update owner's reverse membership index if name changed and index exists
      if (newName !== undefined) {
        const memDoc = await transaction.get(ownerMembershipRef);
        if (memDoc.exists) {
          transaction.update(ownerMembershipRef, {
            workspaceName: newName,
          });
        }

        await logAuditEvent(
          adminDb,
          {
            workspaceId,
            actorUid: user.uid,
            action: "WORKSPACE_RENAMED",
            metadata: {
              oldName,
              newName,
            },
          },
          transaction
        );
      }

      return {
        id: workspaceId,
        name: newName ?? oldName,
        settings: nextSettings,
        storage: {
          maxUploadSizeMb: nextSettings.maxUploadSizeMb,
          maxUploadSizeBytes: nextSettings.maxUploadSizeMb * 1024 * 1024,
          maxUploadSizeLabel: `${nextSettings.maxUploadSizeMb} MB`,
        },
        updatedAt: new Date().toISOString(),
      };
    });

    if ("notFound" in updated && updated.notFound) {
      return NextResponse.json(
        { error: "Workspace not found" },
        { status: 404 }
      );
    }

    if (maxUploadSizeMb !== undefined || disabledTypes !== undefined) {
      await publishWorkspaceEvent(workspaceId, {
        type: "share:updated",
        actorUid: user.uid,
      }).catch(() => {});
    }

    return NextResponse.json(updated, { status: 200 });
  } catch (error) {
    console.error("[SyncShelf Workspace API] Error updating workspace:", error);
    return NextResponse.json(
      { error: "Internal server error updating workspace" },
      { status: 500 }
    );
  }
}
