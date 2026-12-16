import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { getAdminDb, classifyServerError } from "@/lib/firebase/admin";
import { verifyAuthToken } from "@/lib/auth/verify-id-token";
import { verifyShareAccess } from "@/lib/shares/share-auth";
import {
  toDateSafe,
  PublicClipboardItem,
  PublicShareMetadata,
} from "@/lib/validation/share";
import { getClientIp } from "@/lib/security/rate-limiter";
import { limitRequest, getOrSetCache } from "@/lib/redis/client";
import { isR2Configured } from "@/lib/r2/client";
import { createPresignedGetUrl } from "@/lib/r2/signed-urls";
import { normalizeWorkspaceSettings } from "@/lib/validation/workspace";
import {
  createWorkspaceRlsContext,
  getRlsItemsCollection,
} from "@/lib/authz/rls-context";
import { getWorkspaceEventVersion } from "@/lib/realtime/workspace-events";

interface RouteParams {
  params: Promise<{
    token: string;
  }>;
}

const SECURITY_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate",
  Pragma: "no-cache",
  Expires: "0",
  "Referrer-Policy": "no-referrer",
  "X-Robots-Tag": "noindex, nofollow, noarchive",
};

/**
 * GET /api/public/shares/[token]
 * Resolves a public share token for anonymous visitors or authenticated users.
 * Respects accessMode: public, authenticated, specific_people.
 * Returns items according to scope: selected_items, board, calendar, workspace.
 */
export async function GET(req: NextRequest, { params }: RouteParams) {
  try {
    // 1. Distributed rate limiting check with in-memory fallback (max 60 req/min per IP)
    const clientIp = getClientIp(req.headers);
    const rateCheck = await limitRequest({
      key: `public_share:${clientIp}`,
      limit: 60,
      windowSeconds: 60,
    });

    if (!rateCheck.success) {
      return NextResponse.json(
        { error: "Too many requests. Please wait a moment and try again." },
        {
          status: 429,
          headers: {
            ...SECURITY_HEADERS,
            "Retry-After": rateCheck.resetSeconds.toString(),
          },
        }
      );
    }

    const { token } = await params;

    // 2. Check for optional Authorization header to detect user identity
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

    // 3. Central Share Authorization Verification
    const authResult = await verifyShareAccess({
      token,
      reqUserUid,
      reqUserEmail,
      requiredPermission: "viewer",
    });

    if (!authResult.authorized) {
      return NextResponse.json(
        {
          error: authResult.error,
          status: authResult.requiresAuth
            ? "auth_required"
            : authResult.status === 410
            ? authResult.error.includes("expired")
              ? "expired"
              : "revoked"
            : "not_found",
          requiresAuth: authResult.requiresAuth || false,
        },
        { status: authResult.status, headers: SECURITY_HEADERS }
      );
    }

    const {
      workspaceId,
      shareId,
      shareData,
      workspaceData,
      shareRef,
      effectivePermission,
    } = authResult;

    const adminDb = getAdminDb();
    const scope = shareData.scope || "selected_items";
    const rlsCtx = createWorkspaceRlsContext({
      actorUid: reqUserUid,
      workspaceId,
      role: effectivePermission,
      scope,
      itemIds: Array.isArray(shareData.itemIds) ? shareData.itemIds : undefined,
      isShareContext: true,
    });
    const itemsCollection = getRlsItemsCollection(adminDb, rlsCtx);
    const r2Ready = isR2Configured();

    // Context-aware delta check: if client passes ?since=<ms> and workspace hasn't changed,
    // skip Firestore item reads completely (0 reads on repeated background refreshes).
    const sinceParam = new URL(req.url).searchParams.get("since");
    const sinceEpoch = sinceParam ? Number(sinceParam) : 0;
    if (sinceEpoch > 0) {
      const evtVersion = await getWorkspaceEventVersion(workspaceId).catch(() => null);
      if (evtVersion && evtVersion.version <= sinceEpoch) {
        const unchangedMetadata: PublicShareMetadata = {
          id: shareId,
          scope,
          status: "active",
          accessMode: shareData.accessMode || "public",
          defaultPermission: shareData.defaultPermission || "viewer",
          allowPublicEditing: !!shareData.allowPublicEditing,
          effectivePermission,
          workspaceName: workspaceData.name || "SyncShelf Workspace",
          workspaceOwnerName:
            workspaceData.ownerDisplayName || workspaceData.name || "Workspace Owner",
          workspaceOwnerAvatarUrl: workspaceData.ownerAvatarUrl || null,
          workspaceSettings: normalizeWorkspaceSettings(workspaceData.settings),
          itemCount: 0,
          title: shareData.title || undefined,
          createdAt: toDateSafe(shareData.createdAt).toISOString(),
          expiresAt: shareData.expiresAt ? toDateSafe(shareData.expiresAt).toISOString() : null,
        };
        return NextResponse.json(
          {
            unchanged: true,
            version: evtVersion.version,
            share: unchangedMetadata,
          },
          { status: 200, headers: SECURITY_HEADERS }
        );
      }
    }

    let publicItems: PublicClipboardItem[] = [];

    if (scope === "item" || scope === "selected_items") {
      // Retrieve only the explicitly shared item IDs
      const sharedItemIds: string[] = Array.isArray(shareData.itemIds)
        ? shareData.itemIds
        : [];

      if (sharedItemIds.length === 0) {
        return NextResponse.json(
          { error: "The shared content is no longer available", status: "unavailable" },
          { status: 404, headers: SECURITY_HEADERS }
        );
      }

      const itemSnapshots = await Promise.all(
        sharedItemIds.map((id) => itemsCollection.doc(id).get())
      );

      for (const snap of itemSnapshots) {
        if (!snap.exists) continue;
        const item = snap.data()!;
        let presignedUrl: string | undefined = undefined;
        const objectKey = item.objectKey || item.r2ObjectKey;
        const fileName = item.originalFileName || item.fileName;
        const fileSizeBytes =
          typeof item.sizeBytes === "number" ? item.sizeBytes : item.fileSizeBytes;

        if (
          (item.type === "image" ||
            item.type === "audio" ||
            item.type === "video" ||
            item.type === "file") &&
          objectKey &&
          r2Ready
        ) {
          const expectedPrefix = `workspaces/${workspaceId}/items/${snap.id}/`;
          if (objectKey.startsWith(expectedPrefix)) {
            try {
              presignedUrl = await createPresignedGetUrl({
                objectKey,
                expiresIn: 300,
                downloadFileName: fileName,
                contentType: item.mimeType,
              });
            } catch (err) {
              console.error(
                `[SyncShelf Public Shares] Failed to presign URL for item ${snap.id}:`,
                err
              );
            }
          }
        }

        publicItems.push({
          id: snap.id,
          type: item.type,
          title: item.title || "Untitled Snippet",
          content: item.content || "",
          language: item.language,
          url: item.url,
          fileName,
          fileSizeBytes,
          mimeType: item.mimeType,
          presignedUrl,
          isPinned: !!item.isPinned,
          calendarDate: item.calendarDate || null,
          createdByDisplayName: item.createdByDisplayName || undefined,
          createdByAvatarUrl: item.createdByAvatarUrl || undefined,
          updatedByDisplayName: item.updatedByDisplayName || undefined,
          updatedByAvatarUrl: item.updatedByAvatarUrl || undefined,
          createdAt: toDateSafe(item.createdAt).toISOString(),
          updatedAt: item.updatedAt ? toDateSafe(item.updatedAt).toISOString() : undefined,
        });
      }

      if (publicItems.length === 0) {
        return NextResponse.json(
          { error: "The shared content is no longer available", status: "unavailable" },
          { status: 404, headers: SECURITY_HEADERS }
        );
      }
    } else {
      // Board, Calendar, or Workspace scope: Cache workspace items in Redis for 15s so
      // 100 concurrent visitors share 1 Firestore read instead of 100 redundant reads.
      publicItems = await getOrSetCache<PublicClipboardItem[]>(
        `pub_share_items:${workspaceId}:all`,
        15,
        async () => {
          const collected: PublicClipboardItem[] = [];
          let itemDocs: FirebaseFirestore.QueryDocumentSnapshot[] = [];
          try {
            const allItemsSnap = await itemsCollection.orderBy("createdAt", "desc").get();
            itemDocs = allItemsSnap.docs;
          } catch (orderErr) {
            console.warn("[SyncShelf Public Shares] orderBy fallback to unordered items read:", orderErr);
            const fallbackSnap = await itemsCollection.get();
            itemDocs = [...fallbackSnap.docs].sort(
              (a, b) =>
                toDateSafe(b.data()?.createdAt).getTime() -
                toDateSafe(a.data()?.createdAt).getTime()
            );
          }

          for (const snap of itemDocs) {
            const item = snap.data()!;
            let presignedUrl: string | undefined = undefined;
            const objectKey = item.objectKey || item.r2ObjectKey;
            const fileName = item.originalFileName || item.fileName;
            const fileSizeBytes =
              typeof item.sizeBytes === "number" ? item.sizeBytes : item.fileSizeBytes;

            if (
              (item.type === "image" ||
                item.type === "audio" ||
                item.type === "video" ||
                item.type === "file") &&
              objectKey &&
              r2Ready
            ) {
              const expectedPrefix = `workspaces/${workspaceId}/items/${snap.id}/`;
              if (objectKey.startsWith(expectedPrefix)) {
                try {
                  presignedUrl = await createPresignedGetUrl({
                    objectKey,
                    expiresIn: 300,
                    downloadFileName: fileName,
                    contentType: item.mimeType,
                  });
                } catch (err) {
                  console.error(
                    `[SyncShelf Public Shares] Failed to presign URL for item ${snap.id}:`,
                    err
                  );
                }
              }
            }

            collected.push({
              id: snap.id,
              type: item.type,
              title: item.title || "Untitled Snippet",
              content: item.content || "",
              language: item.language,
              url: item.url,
              fileName,
              fileSizeBytes,
              mimeType: item.mimeType,
              presignedUrl,
              isPinned: !!item.isPinned,
              calendarDate: item.calendarDate || null,
              createdByDisplayName: item.createdByDisplayName || undefined,
              createdByAvatarUrl: item.createdByAvatarUrl || undefined,
              updatedByDisplayName: item.updatedByDisplayName || undefined,
              updatedByAvatarUrl: item.updatedByAvatarUrl || undefined,
              createdAt: toDateSafe(item.createdAt).toISOString(),
              updatedAt: item.updatedAt ? toDateSafe(item.updatedAt).toISOString() : undefined,
            });
          }
          return collected;
        }
      );
    }

    // Increment view count asynchronously
    if (shareRef) {
      shareRef.update({ viewCount: FieldValue.increment(1) }).catch(() => {});
    }

    // Auto-register authenticated link editors as scoped collaborators & record in Recently Visited Spaces
    if (reqUserUid) {
      const now = FieldValue.serverTimestamp();

      const isInvitedUser = Boolean(
        reqUserEmail &&
          Array.isArray(shareData.invitedRecipients) &&
          shareData.invitedRecipients.some(
            (r: any) =>
              typeof r?.email === "string" &&
              r.email.toLowerCase().trim() === reqUserEmail!.toLowerCase().trim()
          )
      );

      // 1. Record/update scoped collaborator if they have edit rights OR were explicitly invited
      if ((effectivePermission === "editor" || isInvitedUser) && reqUserUid !== workspaceData.ownerUid) {
        const collabRef = adminDb
          .collection("workspaces")
          .doc(workspaceId)
          .collection("sharedCollaborators")
          .doc(reqUserUid);

        collabRef.get().then((snap) => {
          if (!snap.exists) {
            return collabRef.set({
              uid: reqUserUid,
              email: reqUserEmail ? reqUserEmail.toLowerCase().trim() : null,
              displayName: reqUserDisplayName || "Collaborator",
              avatarUrl: reqUserAvatarUrl || null,
              shareId,
              role: effectivePermission,
              source: isInvitedUser
                ? "invited"
                : shareData.accessMode === "public"
                ? "public_link_edit"
                : "authenticated_link",
              scope: shareData.scope || "board",
              status: "active",
              joinedAt: now,
              lastActivityAt: now,
            });
          } else {
            return collabRef.update({
              role: effectivePermission,
              lastActivityAt: now,
              status: "active",
              ...(reqUserEmail ? { email: reqUserEmail.toLowerCase().trim() } : {}),
              ...(reqUserDisplayName ? { displayName: reqUserDisplayName } : {}),
              ...(reqUserAvatarUrl ? { avatarUrl: reqUserAvatarUrl } : {}),
            });
          }
        }).catch((err) => {
          console.warn("[SyncShelf] Failed updating scoped collaborator record:", err);
        });
      }

      // 2. Register or update Recently Visited Spaces for this user
      const recentData = {
        shareId,
        workspaceId,
        token,
        workspaceName: workspaceData.name || "Shared Workspace",
        title: shareData.title || null,
        scope: shareData.scope || "board",
        effectivePermission,
        ownerDisplayName:
          workspaceData.ownerDisplayName || workspaceData.name || "Workspace Owner",
        ownerAvatarUrl: workspaceData.ownerAvatarUrl || null,
        itemCount: publicItems.length,
        lastVisitedAt: now,
        visitedAt: now,
      };

      Promise.all([
        adminDb
          .collection("users")
          .doc(reqUserUid)
          .collection("recentSpaces")
          .doc(shareId)
          .set(recentData, { merge: true }),
        adminDb
          .collection("users")
          .doc(reqUserUid)
          .collection("recentShares")
          .doc(shareId)
          .set(recentData, { merge: true }),
      ]).catch((err) => {
        console.warn("[SyncShelf] Failed updating recent spaces:", err);
      });
    }

    // Public share metadata
    const publicMetadata: PublicShareMetadata = {
      id: shareId,
      scope,
      status: "active",
      accessMode: shareData.accessMode || "public",
      defaultPermission: shareData.defaultPermission || "viewer",
      allowPublicEditing: !!shareData.allowPublicEditing,
      effectivePermission,
      workspaceName: workspaceData.name || "SyncShelf Workspace",
      workspaceOwnerName: workspaceData.ownerDisplayName || workspaceData.name || "Workspace Owner",
      workspaceOwnerAvatarUrl: workspaceData.ownerAvatarUrl || null,
      workspaceSettings: normalizeWorkspaceSettings(workspaceData.settings),
      itemCount: publicItems.length,
      title: shareData.title || undefined,
      createdAt: toDateSafe(shareData.createdAt).toISOString(),
      expiresAt: shareData.expiresAt ? toDateSafe(shareData.expiresAt).toISOString() : null,
    };

    return NextResponse.json(
      {
        share: publicMetadata,
        items: publicItems,
      },
      {
        status: 200,
        headers: SECURITY_HEADERS,
      }
    );
  } catch (error) {
    console.error("[SyncShelf Public Shares] Error resolving share:", error);
    const code = classifyServerError(error);
    if (code === "ADMIN_CONFIG_MISSING") {
      return NextResponse.json(
        {
          error: "Server Firebase Admin credentials are not configured on this deployment.",
          status: "error",
          code,
        },
        { status: 503, headers: SECURITY_HEADERS }
      );
    }
    if (code === "FIRESTORE_QUOTA_EXCEEDED") {
      return NextResponse.json(
        {
          error: "Firestore daily quota exceeded. Please try again after the quota resets or upgrade the Firebase plan.",
          status: "error",
          code,
        },
        { status: 503, headers: SECURITY_HEADERS }
      );
    }
    return NextResponse.json(
      { error: "Internal server error resolving share", status: "error", code },
      { status: 500, headers: SECURITY_HEADERS }
    );
  }
}
