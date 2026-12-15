import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import crypto from "crypto";
import { getAdminDb } from "@/lib/firebase/admin";
import { verifyAuthToken } from "@/lib/auth/verify-id-token";
import { verifyShareAccess } from "@/lib/shares/share-auth";
import { hasR2Config } from "@/lib/env";
import { createPresignedPutUrl, verifyR2ObjectHead } from "@/lib/r2/signed-urls";
import { createUploadIntentToken, verifyUploadIntentToken } from "@/lib/r2/intent-token";
import { isMimeTypeAllowed, MAX_FILE_SIZE_BYTES } from "@/lib/validation/item";
import { normalizeWorkspaceSettings } from "@/lib/validation/workspace";
import { logAuditEvent } from "@/lib/audit/audit-logger";
import { publishWorkspaceEvent } from "@/lib/realtime/workspace-events";
import { getClientIp } from "@/lib/security/rate-limiter";
import { limitRequest } from "@/lib/redis/client";
import { z } from "zod";

const publicSignSchema = z.object({
  fileName: z.string().trim().min(1).max(255),
  fileSizeBytes: z.number().int().positive().max(MAX_FILE_SIZE_BYTES),
  mimeType: z.string().trim().min(1).max(120),
  type: z.enum(["image", "audio", "video", "file"]),
});

const publicFinalizeSchema = z.object({
  intentToken: z.string().min(1),
  title: z.string().trim().min(1).max(100).optional(),
  calendarDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable()
    .optional(),
});

interface RouteParams {
  params: Promise<{
    token: string;
  }>;
}

/**
 * POST /api/public/shares/[token]/upload
 * Upload handling (sign & finalize) for editors on shared workspaces.
 */
export async function POST(req: NextRequest, { params }: RouteParams) {
  try {
    const { token } = await params;

    // Rate limit public share uploads per IP (max 25 upload ops/min)
    const clientIp = getClientIp(req.headers);
    const rateCheck = await limitRequest({
      key: `public_upload:${clientIp}`,
      limit: 25,
      windowSeconds: 60,
    });
    if (!rateCheck.success) {
      return NextResponse.json(
        { error: "Upload rate limit exceeded. Please wait a minute before uploading more files." },
        { status: 429, headers: { "Retry-After": rateCheck.resetSeconds.toString() } }
      );
    }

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

    const { workspaceId, shareRef, shareData } = authResult;
    const body = await req.json().catch(() => ({}));
    const action = body.action || "sign";

    if (!hasR2Config()) {
      return NextResponse.json(
        { error: "Cloudflare R2 storage is not configured on this server." },
        { status: 503 }
      );
    }

    const adminDb = getAdminDb();
    const creatorId = reqUserUid || `shared_editor_${authResult.shareId.slice(0, 8)}`;

    if (action === "sign") {
      const signParse = publicSignSchema.safeParse(body);
      if (!signParse.success) {
        return NextResponse.json(
          {
            error: "Invalid upload parameters or file exceeds 25 MB limit",
            details: signParse.error.flatten().fieldErrors,
          },
          { status: 400 }
        );
      }

      const { fileName, fileSizeBytes, mimeType, type } = signParse.data;

      try {
        const wsDoc = await adminDb.collection("workspaces")?.doc?.(workspaceId)?.get?.();
        if (wsDoc?.exists) {
          const wsSettings = normalizeWorkspaceSettings(wsDoc.data()?.settings);
          if (wsSettings.disabledTypes.includes(type)) {
            return NextResponse.json(
              { error: `Uploads for '${type}' are turned off by the workspace admin.` },
              { status: 403 }
            );
          }
          const maxBytes = wsSettings.maxUploadSizeMb * 1024 * 1024;
          if (fileSizeBytes > maxBytes) {
            return NextResponse.json(
              { error: `File exceeds the workspace upload limit of ${wsSettings.maxUploadSizeMb} MB.` },
              { status: 400 }
            );
          }
        }
      } catch {
        // Ignore workspace lookup error
      }

      if (!isMimeTypeAllowed(type, mimeType)) {
        return NextResponse.json(
          { error: `MIME type '${mimeType}' is not allowed for content type '${type}'` },
          { status: 400 }
        );
      }

      const itemId = crypto.randomUUID();
      const sanitizedFileName = fileName.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 100);
      const objectKey = `workspaces/${workspaceId}/items/${itemId}/${sanitizedFileName}`;

      const uploadUrl = await createPresignedPutUrl({
        objectKey,
        contentType: mimeType,
        contentLength: fileSizeBytes,
        expiresIn: 300,
      });

      const intentToken = createUploadIntentToken({
        workspaceId,
        itemId,
        objectKey,
        expectedSizeBytes: fileSizeBytes,
        expectedMimeType: mimeType,
        type,
        title: fileName.slice(0, 100),
        tags: [],
        isPinned: false,
        originalFileName: sanitizedFileName,
        userId: creatorId,
      });

      return NextResponse.json(
        {
          uploadUrl,
          objectKey,
          intentToken,
          itemId,
        },
        { status: 200 }
      );
    } else if (action === "finalize") {
      const finalizeParse = publicFinalizeSchema.safeParse(body);
      if (!finalizeParse.success) {
        return NextResponse.json(
          { error: "Invalid upload finalization payload" },
          { status: 400 }
        );
      }

      const { intentToken, title, calendarDate } = finalizeParse.data;

      let verifiedIntent;
      try {
        verifiedIntent = verifyUploadIntentToken(intentToken);
      } catch (err: any) {
        return NextResponse.json(
          { error: `Invalid or expired upload intent token: ${err?.message || "verification failed"}` },
          { status: 400 }
        );
      }

      if (verifiedIntent.workspaceId !== workspaceId) {
        return NextResponse.json(
          { error: "Upload intent token does not match workspace" },
          { status: 403 }
        );
      }

      if (verifiedIntent.userId !== creatorId) {
        return NextResponse.json(
          { error: "Upload intent token was not issued to this collaborator" },
          { status: 403 }
        );
      }

      const headResult = await verifyR2ObjectHead({
        objectKey: verifiedIntent.objectKey,
        expectedMimeType: verifiedIntent.expectedMimeType,
        expectedSizeBytes: verifiedIntent.expectedSizeBytes,
      });

      if (!headResult.exists || !headResult.valid) {
        return NextResponse.json(
          { error: headResult.error || "Uploaded file verification failed" },
          { status: 400 }
        );
      }

      const itemRef = adminDb
        .collection("workspaces")
        .doc(workspaceId)
        .collection("items")
        .doc(verifiedIntent.itemId);

      const existing = await itemRef.get();
      if (existing.exists) {
        return NextResponse.json(
          { error: "Clipboard item already exists" },
          { status: 409 }
        );
      }

      const now = FieldValue.serverTimestamp();
      const itemData = {
        id: verifiedIntent.itemId,
        workspaceId,
        type: verifiedIntent.type,
        title: title || verifiedIntent.objectKey.split("/").pop() || "Uploaded File",
        content: `Stored file: ${verifiedIntent.objectKey}`,
        r2ObjectKey: verifiedIntent.objectKey,
        objectKey: verifiedIntent.objectKey,
        fileName: verifiedIntent.objectKey.split("/").pop(),
        fileSizeBytes: headResult.sizeBytes || verifiedIntent.expectedSizeBytes,
        mimeType: headResult.mimeType || verifiedIntent.expectedMimeType,
        calendarDate: calendarDate || null,
        createdBy: creatorId,
        createdAt: now,
        updatedAt: now,
        isPinned: false,
        tags: [],
      };

      await itemRef.set(itemData);

      await publishWorkspaceEvent(workspaceId, {
        type: "item:created",
        itemId: verifiedIntent.itemId,
        actorUid: creatorId,
      });

      if (shareData.scope === "selected_items" || shareData.scope === "item") {
        await shareRef.update({
          itemIds: FieldValue.arrayUnion(verifiedIntent.itemId),
        });
      }

      await logAuditEvent(adminDb, {
        workspaceId,
        actorUid: creatorId,
        action: "SHARE_ITEM_CREATED",
        itemId: verifiedIntent.itemId,
        metadata: {
          shareId: authResult.shareId,
          type: verifiedIntent.type,
          fileName: itemData.fileName,
        },
      });

      return NextResponse.json(
        {
          item: {
            id: verifiedIntent.itemId,
            type: verifiedIntent.type,
            title: itemData.title,
            fileName: itemData.fileName,
            fileSizeBytes: itemData.fileSizeBytes,
            mimeType: itemData.mimeType,
            calendarDate: calendarDate || null,
            createdAt: new Date().toISOString(),
          },
        },
        { status: 201 }
      );
    }

    return NextResponse.json({ error: "Invalid action" }, { status: 400 });
  } catch (error) {
    console.error("[SyncShelf Public Shares Upload API] Error:", error);
    return NextResponse.json(
      { error: "Internal server error handling upload" },
      { status: 500 }
    );
  }
}
