import { NextRequest } from "next/server";
import { getAdminDb } from "@/lib/firebase/admin";
import { verifyAuthToken } from "@/lib/auth/verify-id-token";
import { verifyShareAccess } from "@/lib/shares/share-auth";
import { toDateSafe, PublicClipboardItem } from "@/lib/validation/share";
import { isR2Configured } from "@/lib/r2/client";
import { createPresignedGetUrl } from "@/lib/r2/signed-urls";
import { getClientIp } from "@/lib/security/rate-limiter";
import { limitRequest } from "@/lib/redis/client";

interface RouteParams {
  params: Promise<{
    token: string;
  }>;
}

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * GET /api/public/shares/[token]/stream
 * Server-Sent Events (SSE) streaming endpoint for live collaborative workspace sharing.
 * Supports `?skipInit=1` when initial items were already loaded via GET /api/public/shares/[token]
 * to avoid duplicate Firestore reads & R2 URL presigning.
 */
export async function GET(req: NextRequest, { params }: RouteParams) {
  const clientIp = getClientIp(req.headers);
  const rateCheck = await limitRequest({
    key: `public_stream:${clientIp}`,
    limit: 30,
    windowSeconds: 60,
  });
  if (!rateCheck.success) {
    return new Response(JSON.stringify({ error: "Too many stream connections" }), {
      status: 429,
      headers: {
        "Content-Type": "application/json",
        "Retry-After": rateCheck.resetSeconds.toString(),
      },
    });
  }

  const { token } = await params;
  const skipInit = req.nextUrl.searchParams.get("skipInit") === "1";

  // Verify auth token if provided
  const authHeader = req.headers.get("authorization");
  let reqUserUid: string | null = null;
  let reqUserEmail: string | null = null;

  if (authHeader) {
    const user = await verifyAuthToken(authHeader);
    if (user) {
      reqUserUid = user.uid;
      reqUserEmail = user.email || null;
    }
  }

  // Validate share access
  const authResult = await verifyShareAccess({
    token,
    reqUserUid,
    reqUserEmail,
  });

  if (!authResult.authorized) {
    return new Response(
      JSON.stringify({
        error: authResult.error,
        requiresAuth: authResult.requiresAuth || false,
      }),
      {
        status: authResult.status,
        headers: { "Content-Type": "application/json" },
      }
    );
  }

  const { workspaceId, shareRef, shareData } = authResult;
  const adminDb = getAdminDb();
  const itemsCollection = adminDb
    .collection("workspaces")
    .doc(workspaceId)
    .collection("items");

  const scope = shareData.scope || "selected_items";
  const sharedItemIds = new Set(shareData.itemIds || []);

  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    start(controller) {
      let isClosed = false;

      const sendEvent = (event: string, data: any) => {
        if (isClosed) return;
        try {
          const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
          controller.enqueue(encoder.encode(payload));
        } catch {
          // Stream might be closed by client
        }
      };

      // 1. Heartbeat timer every 25 seconds to prevent proxy timeouts with minimal overhead
      const heartbeatInterval = setInterval(() => {
        if (isClosed) return;
        try {
          controller.enqueue(encoder.encode(": heartbeat\n\n"));
        } catch {
          clearInterval(heartbeatInterval);
        }
      }, 25000);

      // 2. Share document + Member role + Workspace listeners (for immediate revocation, expiration, or live role/accessMode/name changes)
      let lastSharePolicySignature = JSON.stringify({
        accessMode: shareData.accessMode || "public",
        allowPublicEditing: !!shareData.allowPublicEditing,
        defaultPermission: shareData.defaultPermission || "viewer",
        scope: shareData.scope || "board",
        invitedRecipients: shareData.invitedRecipients || [],
        itemIds: shareData.itemIds || [],
        effectivePermission: authResult.effectivePermission,
        workspaceName: authResult.workspaceData?.name || "",
      });

      const syncPolicyAndEmit = async () => {
        if (isClosed) return;
        try {
          const freshAuth = await verifyShareAccess({
            token,
            reqUserUid,
            reqUserEmail,
            requiredPermission: "viewer",
          });

          if (!freshAuth.authorized) {
            if (freshAuth.status === 410) {
              const isExpired = freshAuth.error.toLowerCase().includes("expired");
              sendEvent(isExpired ? "share:expired" : "share:revoked", {
                message: freshAuth.error,
              });
            } else {
              sendEvent("share:access_denied", {
                status: freshAuth.requiresAuth ? "auth_required" : "forbidden",
                requiresAuth: Boolean(freshAuth.requiresAuth),
                error: freshAuth.error,
              });
            }
            cleanup();
            return;
          }

          const nextPolicySignature = JSON.stringify({
            accessMode: freshAuth.shareData.accessMode || "public",
            allowPublicEditing: !!freshAuth.shareData.allowPublicEditing,
            defaultPermission: freshAuth.shareData.defaultPermission || "viewer",
            scope: freshAuth.shareData.scope || "board",
            invitedRecipients: freshAuth.shareData.invitedRecipients || [],
            itemIds: freshAuth.shareData.itemIds || [],
            effectivePermission: freshAuth.effectivePermission,
            workspaceName: freshAuth.workspaceData?.name || "",
          });

          if (nextPolicySignature !== lastSharePolicySignature) {
            lastSharePolicySignature = nextPolicySignature;
            sendEvent("share:permissions_updated", {
              effectivePermission: freshAuth.effectivePermission,
              scope: freshAuth.shareData.scope || "board",
              accessMode: freshAuth.shareData.accessMode || "public",
              allowPublicEditing: !!freshAuth.shareData.allowPublicEditing,
              defaultPermission: freshAuth.shareData.defaultPermission || "viewer",
              workspaceName: freshAuth.workspaceData?.name || "SyncShelf Workspace",
              timestamp: Date.now(),
            });
          }
        } catch (err) {
          console.error("[Share Stream] Policy sync error:", err);
        }
      };

      const unsubShare = shareRef.onSnapshot(
        (snap: any) => {
          if (!snap.exists) {
            sendEvent("share:revoked", { message: "Share link was deleted" });
            cleanup();
            return;
          }
          const currentData = snap.data();
          if (currentData.status === "revoked") {
            sendEvent("share:revoked", { message: "Share link has been revoked" });
            cleanup();
            return;
          }
          if (currentData.expiresAt) {
            const exp = toDateSafe(currentData.expiresAt);
            if (exp < new Date()) {
              sendEvent("share:expired", { message: "Share link has expired" });
              cleanup();
              return;
            }
          }
          syncPolicyAndEmit();
        },
        (err: any) => {
          console.error("[Share Stream] Share snapshot error:", err);
        }
      );

      let isFirstMemberSnap = true;
      const unsubMember = reqUserUid
        ? adminDb
            .collection("workspaces")
            .doc(workspaceId)
            .collection("members")
            .doc(reqUserUid)
            .onSnapshot(
              () => {
                if (isFirstMemberSnap) {
                  isFirstMemberSnap = false;
                  return;
                }
                syncPolicyAndEmit();
              },
              () => {}
            )
        : () => {};

      let isFirstWsSnap = true;
      const unsubWorkspace = adminDb
        .collection("workspaces")
        .doc(workspaceId)
        .onSnapshot(
          () => {
            if (isFirstWsSnap) {
              isFirstWsSnap = false;
              return;
            }
            syncPolicyAndEmit();
          },
          () => {}
        );

      // Helper to format item
      const formatItem = async (snap: any): Promise<PublicClipboardItem> => {
        const item = snap.data();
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
          isR2Configured()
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
                `[Share Stream] Failed to presign URL for item ${snap.id}:`,
                err
              );
            }
          }
        }

        return {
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
        };
      };

      // 3. Items collection listener
      let isFirstSnapshot = true;
      const unsubItems = itemsCollection.orderBy("createdAt", "desc").onSnapshot(
        async (snapshot: any) => {
          if (isClosed) return;

          if (isFirstSnapshot) {
            isFirstSnapshot = false;
            if (skipInit) {
              // Initial state was already fetched via GET /api/public/shares/[token]
              sendEvent("sync:ready", { itemCount: snapshot.docs.length });
              return;
            }
            const initialItems: PublicClipboardItem[] = [];

            for (const doc of snapshot.docs) {
              if (
                scope === "item" ||
                scope === "selected_items"
              ) {
                if (!sharedItemIds.has(doc.id)) continue;
              }
              const formatted = await formatItem(doc);
              initialItems.push(formatted);
            }

            sendEvent("sync:init", { items: initialItems });
            return;
          }

          // Handle granular docChanges
          for (const change of snapshot.docChanges()) {
            const doc = change.doc;
            const itemId = doc.id;

            if (scope === "item" || scope === "selected_items") {
              if (!sharedItemIds.has(itemId)) continue;
            }

            if (change.type === "added") {
              const formatted = await formatItem(doc);
              sendEvent("item:created", { item: formatted });
            } else if (change.type === "modified") {
              const formatted = await formatItem(doc);
              sendEvent("item:updated", { item: formatted });
            } else if (change.type === "removed") {
              sendEvent("item:deleted", { itemId });
            }
          }
        },
        (err: any) => {
          console.error("[Share Stream] Items snapshot error:", err);
        }
      );

      const cleanup = () => {
        if (isClosed) return;
        isClosed = true;
        clearInterval(heartbeatInterval);
        try {
          unsubShare();
          unsubMember();
          unsubWorkspace();
          unsubItems();
        } catch {}
        try {
          controller.close();
        } catch {}
      };

      req.signal.addEventListener("abort", cleanup);
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
      "Referrer-Policy": "no-referrer",
      "X-Robots-Tag": "noindex, nofollow, noarchive",
    },
  });
}
