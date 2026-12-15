import { NextRequest, NextResponse } from "next/server";
import { verifyAuthToken } from "@/lib/auth/verify-id-token";
import { verifyShareAccess } from "@/lib/shares/share-auth";
import { getWorkspaceEventVersion } from "@/lib/realtime/workspace-events";
import { getClientIp } from "@/lib/security/rate-limiter";
import { limitRequest } from "@/lib/redis/client";

interface RouteParams {
  params: Promise<{
    token: string;
  }>;
}

export const dynamic = "force-dynamic";

/**
 * GET /api/public/shares/[token]/events?since=<epochMs>
 * Ultra-lightweight catch-up check when a shared tab wakes from background/offline.
 * Checks Redis version stamp without querying Firestore items or R2 presigned URLs.
 */
export async function GET(req: NextRequest, { params }: RouteParams) {
  try {
    const clientIp = getClientIp(req.headers);
    const rateCheck = await limitRequest({
      key: `public_events:${clientIp}`,
      limit: 60,
      windowSeconds: 60,
    });
    if (!rateCheck.success) {
      return NextResponse.json(
        { error: "Too many event checks" },
        {
          status: 429,
          headers: {
            "Cache-Control": "no-store",
            "Retry-After": rateCheck.resetSeconds.toString(),
          },
        }
      );
    }

    const { token } = await params;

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
            : "forbidden",
          requiresAuth: authResult.requiresAuth || false,
        },
        {
          status: authResult.status,
          headers: { "Cache-Control": "no-store" },
        }
      );
    }

    const sinceParam = req.nextUrl.searchParams.get("since");
    const since = sinceParam ? Number(sinceParam) : 0;

    const latest = await getWorkspaceEventVersion(authResult.workspaceId);

    const changed = Boolean(latest && since > 0 && latest.version > since);

    return NextResponse.json(
      {
        changed,
        version: latest?.version || Date.now(),
        lastEventType: latest?.lastEventType || null,
        effectivePermission: authResult.effectivePermission,
      },
      {
        status: 200,
        headers: { "Cache-Control": "no-store" },
      }
    );
  } catch (error) {
    console.error("[SyncShelf Share Events Check] Error:", error);
    return NextResponse.json(
      { changed: true, error: "Check fallback" },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  }
}
