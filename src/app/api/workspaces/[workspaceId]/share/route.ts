import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { getAdminAuth, getAdminDb, classifyServerError } from "@/lib/firebase/admin";
import { verifyAuthToken } from "@/lib/auth/verify-id-token";
import { canViewWorkspace, getWorkspaceMemberRole } from "@/lib/authz/permissions";
import {
  generateShareToken,
  encryptShareToken,
  decryptShareToken,
} from "@/lib/shares/share-crypto";
import {
  updateCanonicalShareSchema,
  toDateSafe,
  SharePermission,
} from "@/lib/validation/share";
import { logAuditEvent } from "@/lib/audit/audit-logger";
import { invalidateCache, getOrSetCache } from "@/lib/redis/client";
import { getAppBaseUrl } from "@/lib/env";
import { publishWorkspaceEvent } from "@/lib/realtime/workspace-events";

interface RouteParams {
  params: Promise<{
    workspaceId: string;
  }>;
}

export interface SharePersonAccess {
  id: string;
  uid?: string;
  email?: string;
  displayName: string;
  avatarUrl?: string | null;
  role: "owner" | "editor" | "viewer";
  source: "owner" | "invited" | "member" | "public_link";
  joined: boolean;
}

const canonicalInitLocks = new Map<
  string,
  Promise<{
    id: string;
    ref: FirebaseFirestore.DocumentReference;
    data: Record<string, any>;
    token?: string;
  }>
>();

async function ensurePublicSharePointer(
  adminDb: FirebaseFirestore.Firestore,
  shareId: string,
  workspaceId: string
): Promise<void> {
  try {
    await getOrSetCache(`ptr_ok:${shareId}`, 300, async () => {
      const pointerRef = adminDb.collection("publicSharePointers").doc(shareId);
      const snap = await pointerRef.get();
      if (!snap.exists || snap.data()?.workspaceId !== workspaceId) {
        await pointerRef.set({ shareId, workspaceId }, { merge: true });
      }
      return workspaceId;
    });
  } catch (err) {
    console.warn("[SyncShelf Share API] Failed ensuring publicSharePointer:", err);
  }
}

async function createCanonicalShareDoc(
  adminDb: FirebaseFirestore.Firestore,
  workspaceId: string,
  ownerUid: string,
  options?: {
    scope?: "board" | "calendar" | "workspace";
    accessMode?: "public" | "specific_people";
    allowPublicEditing?: boolean;
    defaultPermission?: "viewer" | "editor";
    invitedRecipients?: Array<{ email: string; permission: SharePermission; addedAt: string }>;
  }
) {
  const { shareId, token, tokenHash } = generateShareToken();
  const encryptedToken = encryptShareToken(token);
  const nowTimestamp = FieldValue.serverTimestamp();

  const sharePayload = {
    shareId,
    workspaceId,
    tokenHash,
    encryptedToken,
    isCanonical: true,
    scope: options?.scope || "workspace",
    itemIds: [],
    accessMode: options?.accessMode || "specific_people",
    defaultPermission: options?.defaultPermission || "viewer",
    allowPublicEditing:
      (options?.accessMode || "specific_people") === "public"
        ? Boolean(options?.allowPublicEditing)
        : false,
    invitedRecipients: options?.invitedRecipients || [],
    title: null,
    status: "active",
    createdBy: ownerUid,
    createdAt: nowTimestamp,
    updatedAt: nowTimestamp,
    expiresAt: null,
    revokedAt: null,
    revokedBy: null,
    viewCount: 0,
  };

  const wsRef = adminDb.collection("workspaces").doc(workspaceId);
  const shareRef = wsRef.collection("shares").doc(shareId);
  const pointerRef = adminDb.collection("publicSharePointers").doc(shareId);

  const batch = adminDb.batch();
  batch.set(shareRef, sharePayload);
  batch.set(pointerRef, {
    shareId,
    workspaceId,
    createdAt: nowTimestamp,
  });
  await batch.commit();

  await logAuditEvent(adminDb, {
    workspaceId,
    actorUid: ownerUid,
    action: "SHARE_CREATED",
    shareId,
    metadata: {
      isCanonical: true,
      scope: sharePayload.scope,
      accessMode: sharePayload.accessMode,
    },
  });

  return { shareId, token, data: { ...sharePayload, createdAt: new Date() } };
}

async function findActiveCanonicalShare(
  adminDb: FirebaseFirestore.Firestore,
  workspaceId: string
): Promise<{ id: string; ref: FirebaseFirestore.DocumentReference; data: Record<string, any> } | null> {
  const sharesCol = adminDb.collection("workspaces").doc(workspaceId).collection("shares");
  const snap = await sharesCol.where("status", "==", "active").get();

  if (snap.empty) return null;

  const now = new Date();
  const activeDocs = snap.docs.filter((d) => {
    const data = d.data();
    if (data.expiresAt && toDateSafe(data.expiresAt) < now) return false;
    return true;
  });

  if (activeDocs.length === 0) return null;

  // Prefer explicit canonical doc with valid encryptedToken
  const canonicalWithToken = activeDocs.find(
    (d) => d.data().isCanonical === true && d.data().encryptedToken
  );
  if (canonicalWithToken) {
    return { id: canonicalWithToken.id, ref: canonicalWithToken.ref, data: canonicalWithToken.data() };
  }

  // Fallback to canonical doc even if created earlier, or any workspace/board share
  const canonicalAny = activeDocs.find((d) => d.data().isCanonical === true);
  if (canonicalAny) {
    return { id: canonicalAny.id, ref: canonicalAny.ref, data: canonicalAny.data() };
  }

  const workspaceLevel = activeDocs.find((d) => {
    const scope = d.data().scope;
    return scope === "workspace" || scope === "board" || scope === "calendar";
  });
  if (workspaceLevel) {
    return { id: workspaceLevel.id, ref: workspaceLevel.ref, data: workspaceLevel.data() };
  }

  return null;
}

async function buildShareResponse(
  req: NextRequest,
  adminDb: FirebaseFirestore.Firestore,
  workspaceId: string,
  wsData: Record<string, any>,
  memberRole: string,
  currentUser: {
    uid: string;
    email?: string | null;
    displayName?: string | null;
    avatarUrl?: string | null;
  },
  shareDoc: { id: string; data: Record<string, any> } | null,
  overrideToken?: string
) {
  const baseUrl = getAppBaseUrl(req);
  const ownerUid = wsData.ownerUid || workspaceId;

  // Fetch members and active scoped collaborators
  const wsRef = adminDb.collection("workspaces").doc(workspaceId);
  const [membersSnap, collabsSnap, ownerUserSnap] = await Promise.all([
    wsRef.collection("members").get(),
    wsRef.collection("sharedCollaborators").get(),
    adminDb.collection("users").doc(ownerUid).get(),
  ]);

  const ownerUserData = ownerUserSnap.exists ? ownerUserSnap.data() : null;
  const ownerEmail =
    (ownerUserData?.email as string | undefined) ||
    (wsData.ownerEmail as string | undefined) ||
    undefined;

  const people: SharePersonAccess[] = [];
  const seenEmails = new Set<string>();
  const seenUids = new Set<string>();

  // 1. Owner first
  const ownerMemberDoc = membersSnap.docs.find((d) => d.id === ownerUid);
  const ownerMemberData = ownerMemberDoc?.data();
  const currentIsOwner = currentUser.uid === ownerUid;
  const resolvedOwnerEmail =
    ownerEmail ||
    ownerMemberData?.email ||
    (currentIsOwner ? currentUser.email || undefined : undefined);
  if (resolvedOwnerEmail) {
    seenEmails.add(resolvedOwnerEmail.toLowerCase().trim());
  }
  seenUids.add(ownerUid);

  people.push({
    id: `owner_${ownerUid}`,
    uid: ownerUid,
    email: resolvedOwnerEmail,
    displayName:
      wsData.ownerDisplayName ||
      ownerUserData?.displayName ||
      ownerMemberData?.displayName ||
      (currentIsOwner ? currentUser.displayName : undefined) ||
      resolvedOwnerEmail?.split("@")[0] ||
      "Workspace Owner",
    avatarUrl:
      wsData.ownerAvatarUrl ||
      ownerUserData?.avatarUrl ||
      (currentIsOwner ? currentUser.avatarUrl : null) ||
      null,
    role: "owner",
    source: "owner",
    joined: true,
  });

  // Map active scoped collaborators by email & uid
  const collabsByEmail = new Map<string, Record<string, any>>();
  const activeCollabs: Array<{ uid: string; data: Record<string, any> }> = [];

  for (const doc of collabsSnap.docs) {
    const data = doc.data();
    if (data.status === "removed") continue;
    activeCollabs.push({ uid: doc.id, data });
    if (data.email && typeof data.email === "string") {
      collabsByEmail.set(data.email.toLowerCase().trim(), { ...data, uid: doc.id });
    }
  }

  // 2. Workspace Members (excluding owner)
  for (const doc of membersSnap.docs) {
    if (doc.id === ownerUid) continue;
    const data = doc.data();
    if (data.status === "suspended" || data.status === "removed") continue;
    const email = typeof data.email === "string" ? data.email.toLowerCase().trim() : undefined;
    if (email) seenEmails.add(email);
    seenUids.add(doc.id);

    people.push({
      id: `member_${doc.id}`,
      uid: doc.id,
      email,
      displayName: data.displayName || email?.split("@")[0] || "Team Member",
      avatarUrl: data.avatarUrl || null,
      role: data.role === "editor" ? "editor" : "viewer",
      source: "member",
      joined: true,
    });
  }

  // 3. Invited Recipients on the canonical share (only visible in full to owner/editors)
  const shareData = shareDoc?.data;
  const invitedList: Array<{ email: string; permission: SharePermission; addedAt: string }> =
    Array.isArray(shareData?.invitedRecipients) ? shareData.invitedRecipients : [];

  for (const r of invitedList) {
    const email = r.email.toLowerCase().trim();
    if (seenEmails.has(email)) continue;
    seenEmails.add(email);

    const matchedCollab = collabsByEmail.get(email);
    if (matchedCollab?.uid) seenUids.add(matchedCollab.uid);

    people.push({
      id: `invited_${email}`,
      uid: matchedCollab?.uid,
      email,
      displayName:
        matchedCollab?.displayName || email.split("@")[0] || email,
      avatarUrl: matchedCollab?.avatarUrl || null,
      role: r.permission === "editor" ? "editor" : "viewer",
      source: "invited",
      joined: Boolean(matchedCollab),
    });
  }

  // 4. Collaborators who joined via public-edit link (not already listed above)
  for (const { uid, data } of activeCollabs) {
    if (seenUids.has(uid)) continue;
    const email = typeof data.email === "string" ? data.email.toLowerCase().trim() : undefined;
    if (email && seenEmails.has(email)) continue;
    if (email) seenEmails.add(email);
    seenUids.add(uid);

    // Honor explicit per-user role assigned by owner; otherwise derive from public editing setting
    const hasExplicitRole = Boolean(data.explicitRole);
    const effectiveCollabRole: SharePermission = hasExplicitRole
      ? data.role === "editor"
        ? "editor"
        : "viewer"
      : shareData?.accessMode === "public" && shareData?.allowPublicEditing && data.role === "editor"
      ? "editor"
      : "viewer";

    people.push({
      id: `collab_${uid}`,
      uid,
      email,
      displayName: data.displayName || "Shared Collaborator",
      avatarUrl: data.avatarUrl || null,
      role: effectiveCollabRole,
      source: "public_link",
      joined: true,
    });
  }

  let rawToken = overrideToken || null;
  if (!rawToken && shareData?.encryptedToken) {
    rawToken = decryptShareToken(shareData.encryptedToken);
  }

  const isPrivileged = memberRole === "owner" || memberRole === "editor";
  const canExposeUrl = isPrivileged || shareData?.accessMode === "public";
  const publicUrl = rawToken && canExposeUrl ? `${baseUrl}/s/${rawToken}` : null;

  return {
    share: shareDoc && shareData
      ? {
          id: shareDoc.id,
          url: publicUrl,
          hasRecoverableUrl: Boolean(publicUrl),
          scope: shareData.scope || "workspace",
          accessMode: shareData.accessMode === "public" ? "public" : "specific_people",
          allowPublicEditing: Boolean(shareData.allowPublicEditing),
          defaultPermission: shareData.defaultPermission || "viewer",
          invitedRecipients: isPrivileged ? invitedList : [],
          status: shareData.status || "active",
          viewCount: shareData.viewCount || 0,
          createdAt: toDateSafe(shareData.createdAt).toISOString(),
        }
      : null,
    workspace: {
      id: workspaceId,
      name: wsData.name || "My Workspace",
      myRole: memberRole,
    },
    people: isPrivileged
      ? people
      : people.filter(
          (p) => p.source === "owner" || p.uid === currentUser.uid || p.source === "member"
        ),
  };
}

/**
 * GET /api/workspaces/[workspaceId]/share
 * Retrieves (and auto-initializes for the owner if missing) the SINGLE canonical
 * Canva-style share configuration + always-visible URL + unified people access list.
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
    const wsRef = adminDb.collection("workspaces").doc(workspaceId);
    const [wsDoc, memberRole] = await Promise.all([
      wsRef.get(),
      getWorkspaceMemberRole(adminDb, workspaceId, user.uid),
    ]);

    const wsData = wsDoc.exists ? wsDoc.data()! : null;
    const role = wsData?.ownerUid === user.uid ? "owner" : memberRole;

    if (!canViewWorkspace(role) || !role) {
      return NextResponse.json(
        { error: "Forbidden: You are not a member of this workspace" },
        { status: 403 }
      );
    }

    if (!wsDoc.exists || !wsData) {
      return NextResponse.json({ error: "Workspace not found" }, { status: 404 });
    }

    let shareDoc = await findActiveCanonicalShare(adminDb, workspaceId);
    let overrideToken: string | undefined = undefined;

    if (role === "owner") {
      // Auto-initialize canonical share on first open if none exists (locked per workspace to prevent duplicates)
      if (!shareDoc) {
        let inflight = canonicalInitLocks.get(workspaceId);
        if (!inflight) {
          inflight = (async () => {
            const recheck = await findActiveCanonicalShare(adminDb, workspaceId);
            if (recheck) {
              return { id: recheck.id, ref: recheck.ref, data: recheck.data };
            }
            const created = await createCanonicalShareDoc(adminDb, workspaceId, user.uid);
            return {
              id: created.shareId,
              ref: adminDb
                .collection("workspaces")
                .doc(workspaceId)
                .collection("shares")
                .doc(created.shareId),
              data: created.data,
              token: created.token,
            };
          })();
          canonicalInitLocks.set(workspaceId, inflight);
        }

        try {
          const resolved = await inflight;
          shareDoc = { id: resolved.id, ref: resolved.ref, data: resolved.data };
          overrideToken = resolved.token;
        } finally {
          if (canonicalInitLocks.get(workspaceId) === inflight) {
            canonicalInitLocks.delete(workspaceId);
          }
        }
      } else if (!shareDoc.data.encryptedToken) {
        // Legacy share created before recoverable encryptedToken existed:
        // Create a recoverable canonical share WITHOUT revoking the legacy link so previously sent URLs keep working.
        const { shareId: newId, token: newToken, data: newData } = await createCanonicalShareDoc(
          adminDb,
          workspaceId,
          user.uid,
          {
            scope:
              shareDoc.data.scope === "board" || shareDoc.data.scope === "calendar"
                ? shareDoc.data.scope
                : "workspace",
            accessMode: shareDoc.data.accessMode === "public" ? "public" : "specific_people",
            allowPublicEditing: Boolean(shareDoc.data.allowPublicEditing),
            defaultPermission: shareDoc.data.defaultPermission === "editor" ? "editor" : "viewer",
            invitedRecipients: Array.isArray(shareDoc.data.invitedRecipients)
              ? shareDoc.data.invitedRecipients
              : [],
          }
        );

        shareDoc = {
          id: newId,
          ref: adminDb.collection("workspaces").doc(workspaceId).collection("shares").doc(newId),
          data: newData,
        };
        overrideToken = newToken;
      }
    }

    if (shareDoc) {
      await ensurePublicSharePointer(adminDb, shareDoc.id, workspaceId);
    }

    const currentUserInfo = {
      uid: user.uid,
      email: user.email || null,
      displayName: user.displayName || user.email?.split("@")[0] || null,
      avatarUrl: user.decodedToken?.picture || null,
    };

    const payload = await buildShareResponse(
      req,
      adminDb,
      workspaceId,
      wsData,
      role,
      currentUserInfo,
      shareDoc,
      overrideToken
    );

    return NextResponse.json(payload, { status: 200 });
  } catch (error) {
    console.error("[SyncShelf Share API] GET error:", error);
    const code = classifyServerError(error);
    if (code === "ADMIN_CONFIG_MISSING") {
      return NextResponse.json(
        { error: "Server Firebase Admin credentials are not configured on this deployment.", code },
        { status: 503 }
      );
    }
    if (code === "FIRESTORE_QUOTA_EXCEEDED") {
      return NextResponse.json(
        { error: "Firestore daily quota exceeded. Please try again after reset or upgrade the Firebase plan.", code },
        { status: 503 }
      );
    }
    return NextResponse.json(
      { error: "Internal server error loading workspace share settings", code },
      { status: 500 }
    );
  }
}

/**
 * PATCH /api/workspaces/[workspaceId]/share
 * Updates the SINGLE canonical Canva-style share configuration:
 * - Toggle accessMode (specific_people vs public)
 * - Toggle allowPublicEditing (Can view vs Can edit)
 * - Add / update / remove invited emails without creating multiple links
 * - Update scope (workspace / board / calendar)
 * Owner only.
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
    const wsRef = adminDb.collection("workspaces").doc(workspaceId);
    const [wsDoc, memberRole] = await Promise.all([
      wsRef.get(),
      getWorkspaceMemberRole(adminDb, workspaceId, user.uid),
    ]);

    const wsData = wsDoc.exists ? wsDoc.data()! : null;
    const role = wsData?.ownerUid === user.uid ? "owner" : memberRole;

    if (role !== "owner") {
      return NextResponse.json(
        { error: "Forbidden: Only workspace owners can manage sharing settings" },
        { status: 403 }
      );
    }

    if (!wsDoc.exists || !wsData) {
      return NextResponse.json({ error: "Workspace not found" }, { status: 404 });
    }

    const body = await req.json().catch(() => ({}));
    const parseResult = updateCanonicalShareSchema.safeParse(body);

    if (!parseResult.success) {
      return NextResponse.json(
        {
          error: "Validation failed",
          details: parseResult.error.flatten().fieldErrors,
        },
        { status: 400 }
      );
    }

    let shareDoc = await findActiveCanonicalShare(adminDb, workspaceId);
    let overrideToken: string | undefined = undefined;

    if (!shareDoc) {
      const created = await createCanonicalShareDoc(adminDb, workspaceId, user.uid);
      shareDoc = {
        id: created.shareId,
        ref: wsRef.collection("shares").doc(created.shareId),
        data: created.data,
      };
      overrideToken = created.token;
    }

    const {
      scope,
      accessMode,
      allowPublicEditing,
      defaultPermission,
      addRecipient,
      updateRecipient,
      removeRecipientEmail,
      updateMemberRole,
      removeCollaboratorUid,
    } = parseResult.data;

    const updates: Record<string, any> = {
      isCanonical: true,
      updatedAt: FieldValue.serverTimestamp(),
    };

    if (scope !== undefined) updates.scope = scope;
    if (accessMode !== undefined) updates.accessMode = accessMode;
    if (allowPublicEditing !== undefined) updates.allowPublicEditing = allowPublicEditing;
    if (defaultPermission !== undefined) updates.defaultPermission = defaultPermission;

    let recipients: Array<{ email: string; permission: SharePermission; addedAt: string }> =
      Array.isArray(shareDoc.data.invitedRecipients) ? [...shareDoc.data.invitedRecipients] : [];

    // Add or update email recipient
    if (addRecipient) {
      const email = addRecipient.email.toLowerCase().trim();
      const existingIdx = recipients.findIndex((r) => r.email.toLowerCase().trim() === email);
      if (existingIdx >= 0) {
        recipients[existingIdx] = {
          ...recipients[existingIdx],
          permission: addRecipient.permission,
        };
      } else {
        recipients.push({
          email,
          permission: addRecipient.permission,
          addedAt: new Date().toISOString(),
        });
      }
      updates.invitedRecipients = recipients;

      // Sync workspace member role if already a member with matching email
      const memberSnap = await wsRef.collection("members").where("email", "==", email).get();
      for (const mDoc of memberSnap.docs) {
        if (mDoc.id !== wsData.ownerUid) {
          await mDoc.ref.update({ role: addRecipient.permission, updatedAt: FieldValue.serverTimestamp() });
          await adminDb
            .collection("users")
            .doc(mDoc.id)
            .collection("workspaceMemberships")
            .doc(workspaceId)
            .set({ role: addRecipient.permission, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
        }
      }

      // Sync sharedCollaborators if already joined via email
      const collabSnap = await wsRef.collection("sharedCollaborators").where("email", "==", email).get();
      for (const cDoc of collabSnap.docs) {
        await cDoc.ref.update({
          role: addRecipient.permission,
          explicitRole: true,
          status: "active",
        });
      }
    }

    if (updateRecipient) {
      const email = updateRecipient.email.toLowerCase().trim();
      const existingIdx = recipients.findIndex((r) => r.email.toLowerCase().trim() === email);
      if (existingIdx >= 0) {
        recipients[existingIdx] = {
          ...recipients[existingIdx],
          permission: updateRecipient.permission,
        };
      } else {
        recipients.push({
          email,
          permission: updateRecipient.permission,
          addedAt: new Date().toISOString(),
        });
      }
      updates.invitedRecipients = recipients;

      const memberSnap = await wsRef.collection("members").where("email", "==", email).get();
      for (const mDoc of memberSnap.docs) {
        if (mDoc.id !== wsData.ownerUid) {
          await mDoc.ref.update({ role: updateRecipient.permission, updatedAt: FieldValue.serverTimestamp() });
          await adminDb
            .collection("users")
            .doc(mDoc.id)
            .collection("workspaceMemberships")
            .doc(workspaceId)
            .set({ role: updateRecipient.permission, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
        }
      }

      const collabSnap = await wsRef.collection("sharedCollaborators").where("email", "==", email).get();
      for (const cDoc of collabSnap.docs) {
        await cDoc.ref.update({
          role: updateRecipient.permission,
          explicitRole: true,
          status: "active",
        });
      }
    }

    if (removeRecipientEmail) {
      const email = removeRecipientEmail.toLowerCase().trim();
      recipients = recipients.filter((r) => r.email.toLowerCase().trim() !== email);
      updates.invitedRecipients = recipients;

      // Also mark any matching sharedCollaborator removed
      const collabSnap = await wsRef.collection("sharedCollaborators").where("email", "==", email).get();
      for (const cDoc of collabSnap.docs) {
        await cDoc.ref.delete();
      }
    }

    if (updateMemberRole && updateMemberRole.uid !== wsData.ownerUid) {
      const memberRef = wsRef.collection("members").doc(updateMemberRole.uid);
      const mSnap = await memberRef.get();
      let resolvedEmail: string | undefined;

      if (mSnap.exists) {
        const mEmail = mSnap.data()?.email;
        if (typeof mEmail === "string" && mEmail.trim()) {
          resolvedEmail = mEmail.toLowerCase().trim();
        }
        await memberRef.update({ role: updateMemberRole.role, updatedAt: FieldValue.serverTimestamp() });
        await adminDb
          .collection("users")
          .doc(updateMemberRole.uid)
          .collection("workspaceMemberships")
          .doc(workspaceId)
          .set({ role: updateMemberRole.role, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
      }

      const collabRef = wsRef.collection("sharedCollaborators").doc(updateMemberRole.uid);
      const cSnap = await collabRef.get();
      if (cSnap.exists) {
        const cEmail = cSnap.data()?.email;
        if (!resolvedEmail && typeof cEmail === "string" && cEmail.trim()) {
          resolvedEmail = cEmail.toLowerCase().trim();
        }
        await collabRef.update({
          role: updateMemberRole.role,
          explicitRole: true,
          status: "active",
        });
      }

      if (resolvedEmail) {
        const rIdx = recipients.findIndex((r) => r.email.toLowerCase().trim() === resolvedEmail);
        if (rIdx >= 0) {
          recipients[rIdx] = { ...recipients[rIdx], permission: updateMemberRole.role };
          updates.invitedRecipients = recipients;
        } else if (cSnap.exists) {
          recipients.push({
            email: resolvedEmail,
            permission: updateMemberRole.role,
            addedAt: new Date().toISOString(),
          });
          updates.invitedRecipients = recipients;
        }
      }
      // Keep recentSpaces / recentShares permission in sync
      Promise.all([
        adminDb
          .collection("users")
          .doc(updateMemberRole.uid)
          .collection("recentSpaces")
          .doc(shareDoc.id)
          .set({ effectivePermission: updateMemberRole.role }, { merge: true }),
        adminDb
          .collection("users")
          .doc(updateMemberRole.uid)
          .collection("recentShares")
          .doc(shareDoc.id)
          .set({ effectivePermission: updateMemberRole.role }, { merge: true }),
      ]).catch(() => {});
    }

    if (removeCollaboratorUid && removeCollaboratorUid !== wsData.ownerUid) {
      const collabRef = wsRef.collection("sharedCollaborators").doc(removeCollaboratorUid);
      const cSnap = await collabRef.get();
      if (cSnap.exists) {
        const cEmail = cSnap.data()?.email;
        if (cEmail) {
          recipients = recipients.filter((r) => r.email.toLowerCase().trim() !== cEmail.toLowerCase().trim());
          updates.invitedRecipients = recipients;
        }
        await collabRef.delete();
      }

      const memberRef = wsRef.collection("members").doc(removeCollaboratorUid);
      const mSnap = await memberRef.get();
      if (mSnap.exists) {
        const mEmail = mSnap.data()?.email;
        if (mEmail) {
          recipients = recipients.filter((r) => r.email.toLowerCase().trim() !== mEmail.toLowerCase().trim());
          updates.invitedRecipients = recipients;
        }
        await memberRef.delete();
        await adminDb
          .collection("users")
          .doc(removeCollaboratorUid)
          .collection("workspaceMemberships")
          .doc(workspaceId)
          .delete();
        await wsRef
          .update({ memberCount: FieldValue.increment(-1), updatedAt: FieldValue.serverTimestamp() })
          .catch(() => {});
      }

      Promise.all([
        adminDb
          .collection("users")
          .doc(removeCollaboratorUid)
          .collection("recentSpaces")
          .doc(shareDoc.id)
          .delete(),
        adminDb
          .collection("users")
          .doc(removeCollaboratorUid)
          .collection("recentShares")
          .doc(shareDoc.id)
          .delete(),
      ]).catch(() => {});
    }

    await shareDoc.ref.update(updates);
    await ensurePublicSharePointer(adminDb, shareDoc.id, workspaceId);
    const effectiveAccessMode =
      updates.accessMode ?? shareDoc.data.accessMode ?? "specific_people";
    const effectiveHasSharedPeople =
      effectiveAccessMode === "public" || recipients.length > 0;
    wsRef
      .update({ hasActiveShare: effectiveHasSharedPeople })
      .catch(() => {});
    await invalidateCache(`share_ptr:${shareDoc.id}`);
    await publishWorkspaceEvent(workspaceId, {
      type: "share:updated",
      shareId: shareDoc.id,
      actorUid: user.uid,
    });

    await logAuditEvent(adminDb, {
      workspaceId,
      actorUid: user.uid,
      action: "SHARE_UPDATED",
      shareId: shareDoc.id,
      metadata: {
        updatedFields: Object.keys(updates),
      },
    }).catch((err) => {
      console.warn("[SyncShelf Share API] Audit log warning:", err);
    });

    const refreshedSnap = await shareDoc.ref.get();
    const updatedShareData = refreshedSnap.data()!;
    const resolvedTokenForSync =
      overrideToken || decryptShareToken(updatedShareData.encryptedToken);

    // Sync /spaces recentSpaces for invited user if they already have a SyncShelf account
    if (addRecipient || updateRecipient) {
      const targetEmail = (addRecipient || updateRecipient)!.email.toLowerCase().trim();
      const targetPerm = (addRecipient || updateRecipient)!.permission;
      if (resolvedTokenForSync) {
        try {
          const targetUser = await getAdminAuth().getUserByEmail(targetEmail);
          if (targetUser?.uid && targetUser.uid !== wsData.ownerUid) {
            const nowTs = FieldValue.serverTimestamp();
            const spaceEntry = {
              shareId: shareDoc.id,
              workspaceId,
              token: resolvedTokenForSync,
              workspaceName: wsData.name || "Shared Workspace",
              title: updatedShareData.title || null,
              scope: updatedShareData.scope || "workspace",
              effectivePermission: targetPerm,
              ownerDisplayName:
                wsData.ownerDisplayName ||
                user.displayName ||
                user.email?.split("@")[0] ||
                "Workspace Owner",
              ownerAvatarUrl: wsData.ownerAvatarUrl || user.decodedToken?.picture || null,
              itemCount: 0,
              lastVisitedAt: nowTs,
              visitedAt: nowTs,
            };
            await Promise.all([
              adminDb
                .collection("users")
                .doc(targetUser.uid)
                .collection("recentSpaces")
                .doc(shareDoc.id)
                .set(spaceEntry, { merge: true }),
              adminDb
                .collection("users")
                .doc(targetUser.uid)
                .collection("recentShares")
                .doc(shareDoc.id)
                .set(spaceEntry, { merge: true }),
            ]);
          }
        } catch {
          // User may not have registered yet; they will get recentSpaces added upon visiting the share link.
        }
      }
    }

    if (removeRecipientEmail) {
      try {
        const targetUser = await getAdminAuth().getUserByEmail(
          removeRecipientEmail.toLowerCase().trim()
        );
        if (targetUser?.uid) {
          await Promise.all([
            adminDb
              .collection("users")
              .doc(targetUser.uid)
              .collection("recentSpaces")
              .doc(shareDoc.id)
              .delete(),
            adminDb
              .collection("users")
              .doc(targetUser.uid)
              .collection("recentShares")
              .doc(shareDoc.id)
              .delete(),
          ]);
        }
      } catch {}
    }

    const currentUserInfo = {
      uid: user.uid,
      email: user.email || null,
      displayName: user.displayName || user.email?.split("@")[0] || null,
      avatarUrl: user.decodedToken?.picture || null,
    };

    const payload = await buildShareResponse(
      req,
      adminDb,
      workspaceId,
      wsData,
      role,
      currentUserInfo,
      { id: shareDoc.id, data: updatedShareData },
      overrideToken
    );

    return NextResponse.json(payload, { status: 200 });
  } catch (error) {
    console.error("[SyncShelf Share API] PATCH error:", error);
    const code = classifyServerError(error);
    if (code === "ADMIN_CONFIG_MISSING") {
      return NextResponse.json(
        { error: "Server Firebase Admin credentials are not configured on this deployment.", code },
        { status: 503 }
      );
    }
    if (code === "FIRESTORE_QUOTA_EXCEEDED") {
      return NextResponse.json(
        { error: "Firestore daily quota exceeded. Please try again after reset or upgrade the Firebase plan.", code },
        { status: 503 }
      );
    }
    return NextResponse.json(
      { error: "Internal server error updating workspace share settings", code },
      { status: 500 }
    );
  }
}

/**
 * POST /api/workspaces/[workspaceId]/share
 * Regenerates the canonical share link (revoking the old URL and issuing a new persistent one)
 * while optionally preserving all invited people & role settings.
 * Owner only.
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
    const wsRef = adminDb.collection("workspaces").doc(workspaceId);
    const [wsDoc, memberRole] = await Promise.all([
      wsRef.get(),
      getWorkspaceMemberRole(adminDb, workspaceId, user.uid),
    ]);

    const wsData = wsDoc.exists ? wsDoc.data()! : null;
    const role = wsData?.ownerUid === user.uid ? "owner" : memberRole;

    if (role !== "owner") {
      return NextResponse.json(
        { error: "Forbidden: Only workspace owners can reset share links" },
        { status: 403 }
      );
    }

    if (!wsDoc.exists || !wsData) {
      return NextResponse.json({ error: "Workspace not found" }, { status: 404 });
    }

    const body = await req.json().catch(() => ({}));
    const clearPeople = Boolean(body?.clearPeople);

    const existing = await findActiveCanonicalShare(adminDb, workspaceId);

    const preservedOptions = existing && !clearPeople
      ? {
          scope:
            existing.data.scope === "board" || existing.data.scope === "calendar"
              ? (existing.data.scope as "board" | "calendar")
              : ("workspace" as const),
          accessMode:
            existing.data.accessMode === "public"
              ? ("public" as const)
              : ("specific_people" as const),
          allowPublicEditing: Boolean(existing.data.allowPublicEditing),
          defaultPermission:
            existing.data.defaultPermission === "editor"
              ? ("editor" as const)
              : ("viewer" as const),
          invitedRecipients: Array.isArray(existing.data.invitedRecipients)
            ? existing.data.invitedRecipients
            : [],
        }
      : undefined;

    if (existing) {
      await existing.ref.update({
        status: "revoked",
        revokedAt: FieldValue.serverTimestamp(),
        revokedBy: user.uid,
      });
      await invalidateCache(`share_ptr:${existing.id}`);
      await logAuditEvent(adminDb, {
        workspaceId,
        actorUid: user.uid,
        action: "SHARE_REVOKED",
        shareId: existing.id,
        metadata: { reason: "canonical_link_reset" },
      });
    }

    const created = await createCanonicalShareDoc(adminDb, workspaceId, user.uid, preservedOptions);

    await publishWorkspaceEvent(workspaceId, {
      type: "share:revoked",
      shareId: existing?.id,
      actorUid: user.uid,
    });

    // Update recentSpaces / recentShares for existing invited recipients & collaborators so /spaces points to the new link
    if (existing && !clearPeople) {
      const syncTargets: Array<{ uid: string; perm: SharePermission }> = [];
      const invitedList = Array.isArray(preservedOptions?.invitedRecipients)
        ? preservedOptions!.invitedRecipients
        : [];
      for (const rec of invitedList) {
        try {
          const targetUser = await getAdminAuth().getUserByEmail(rec.email.toLowerCase().trim());
          if (targetUser?.uid && targetUser.uid !== wsData.ownerUid) {
            syncTargets.push({ uid: targetUser.uid, perm: rec.permission });
          }
        } catch {}
      }

      if (syncTargets.length > 0) {
        const nowTs = FieldValue.serverTimestamp();
        await Promise.allSettled(
          syncTargets.map(async ({ uid, perm }) => {
            const spaceEntry = {
              shareId: created.shareId,
              workspaceId,
              token: created.token,
              workspaceName: wsData.name || "Shared Workspace",
              title: created.data.title || null,
              scope: created.data.scope || "workspace",
              effectivePermission: perm,
              ownerDisplayName:
                wsData.ownerDisplayName ||
                user.displayName ||
                user.email?.split("@")[0] ||
                "Workspace Owner",
              ownerAvatarUrl: wsData.ownerAvatarUrl || user.decodedToken?.picture || null,
              itemCount: 0,
              lastVisitedAt: nowTs,
              visitedAt: nowTs,
            };
            await Promise.all([
              adminDb.collection("users").doc(uid).collection("recentSpaces").doc(existing.id).delete().catch(() => {}),
              adminDb.collection("users").doc(uid).collection("recentShares").doc(existing.id).delete().catch(() => {}),
              adminDb.collection("users").doc(uid).collection("recentSpaces").doc(created.shareId).set(spaceEntry, { merge: true }),
              adminDb.collection("users").doc(uid).collection("recentShares").doc(created.shareId).set(spaceEntry, { merge: true }),
            ]);
          })
        );
      }
    }

    const currentUserInfo = {
      uid: user.uid,
      email: user.email || null,
      displayName: user.displayName || user.email?.split("@")[0] || null,
      avatarUrl: user.decodedToken?.picture || null,
    };

    const payload = await buildShareResponse(
      req,
      adminDb,
      workspaceId,
      wsData,
      role,
      currentUserInfo,
      { id: created.shareId, data: created.data },
      created.token
    );

    return NextResponse.json(payload, { status: 201 });
  } catch (error) {
    console.error("[SyncShelf Share API] POST error:", error);
    return NextResponse.json(
      { error: "Internal server error resetting share link" },
      { status: 500 }
    );
  }
}

/**
 * DELETE /api/workspaces/[workspaceId]/share
 * Disables / revokes the canonical share link.
 * Owner only.
 */
export async function DELETE(req: NextRequest, { params }: RouteParams) {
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
    const wsDoc = await adminDb.collection("workspaces").doc(workspaceId).get();
    const memberRole = await getWorkspaceMemberRole(adminDb, workspaceId, user.uid);
    const role =
      wsDoc.exists && wsDoc.data()?.ownerUid === user.uid ? "owner" : memberRole;

    if (role !== "owner") {
      return NextResponse.json(
        { error: "Forbidden: Only workspace owners can revoke share links" },
        { status: 403 }
      );
    }

    const existing = await findActiveCanonicalShare(adminDb, workspaceId);
    if (existing) {
      await existing.ref.update({
        status: "revoked",
        revokedAt: FieldValue.serverTimestamp(),
        revokedBy: user.uid,
      });
      await invalidateCache(`share_ptr:${existing.id}`);
      await logAuditEvent(adminDb, {
        workspaceId,
        actorUid: user.uid,
        action: "SHARE_REVOKED",
        shareId: existing.id,
        metadata: { reason: "canonical_share_disabled" },
      });
    }

    return NextResponse.json({ status: "revoked" }, { status: 200 });
  } catch (error) {
    console.error("[SyncShelf Share API] DELETE error:", error);
    return NextResponse.json(
      { error: "Internal server error revoking share link" },
      { status: 500 }
    );
  }
}
