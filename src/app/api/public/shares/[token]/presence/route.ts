import { NextRequest, NextResponse } from "next/server";
import { verifyAuthToken } from "@/lib/auth/verify-id-token";
import { verifyShareAccess } from "@/lib/shares/share-auth";
import { updateAndGetPresence } from "@/lib/presence/presence-store";
import { CollaboratorPresence } from "@/features/presence/presence-types";
import { getClientIp } from "@/lib/security/rate-limiter";
import { limitRequest } from "@/lib/redis/client";

const VALID_LANES = new Set(["text", "code", "link", "image", "audio", "video", "file"]);

interface RouteParams {
  params: Promise<{
    token: string;
  }>;
}

export const dynamic = "force-dynamic";

/**
 * POST /api/public/shares/[token]/presence
 * Heartbeat endpoint for active presence in a shared space.
 */
export async function POST(req: NextRequest, { params }: RouteParams) {
  try {
    const { token } = await params;

    const clientIp = getClientIp(req.headers);
    const rateCheck = await limitRequest({
      key: `public_presence:${clientIp}`,
      limit: 60,
      windowSeconds: 60,
    });
    if (!rateCheck.success) {
      return NextResponse.json(
        { error: "Too many presence requests" },
        { status: 429, headers: { "Retry-After": rateCheck.resetSeconds.toString() } }
      );
    }

    const authHeader = req.headers.get("authorization");
    let reqUserUid: string | null = null;
    let reqUserEmail: string | null = null;
    let userRecord: any = null;

    if (authHeader) {
      userRecord = await verifyAuthToken(authHeader);
      if (userRecord) {
        reqUserUid = userRecord.uid;
        reqUserEmail = userRecord.email || null;
      }
    }

    const authResult = await verifyShareAccess({
      token,
      reqUserUid,
      reqUserEmail,
    });

    if (!authResult.authorized) {
      return NextResponse.json(
        { error: authResult.error },
        { status: authResult.status }
      );
    }

    const body = await req.json().catch(() => ({}));
    const view: "board" | "calendar" = body.view === "calendar" ? "calendar" : "board";
    const activeLane =
      typeof body.activeLane === "string" && VALID_LANES.has(body.activeLane)
        ? body.activeLane
        : null;
    const rawAnonId = typeof body.anonId === "string" ? body.anonId.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 32) : "";

    // Prevent unauthenticated visitors from spoofing authenticated UIDs
    const userId = userRecord?.uid || (rawAnonId ? `anon_${rawAnonId}` : `anon_${token.slice(0, 8)}`);
    const displayName =
      userRecord?.displayName ||
      (userRecord?.email ? userRecord.email.split("@")[0] : "Anonymous Viewer");

    const effectiveRole = authResult.effectivePermission === "editor" ? "editor" : "viewer";

    const collaborator: CollaboratorPresence = {
      userId,
      displayName,
      avatarUrl: (userRecord?.decodedToken?.picture as string) || null,
      view,
      activeLane,
      role: effectiveRole,
      lastActiveAt: Date.now(),
    };

    const collaborators = await updateAndGetPresence(authResult.workspaceId, collaborator);

    return NextResponse.json({ collaborators }, { status: 200 });
  } catch (err: any) {
    console.error("[Public Share Presence Error]", err);
    return NextResponse.json({ collaborators: [] }, { status: 200 });
  }
}
