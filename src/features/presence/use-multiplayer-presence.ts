"use client";

import * as React from "react";
import { useAuth } from "@/features/auth/auth-context";
import { getAuthHeaders } from "@/features/auth/auth-helpers";
import { CollaboratorPresence } from "./presence-types";

interface UseMultiplayerPresenceOptions {
  workspaceId?: string | null;
  shareToken?: string | null;
  view?: "board" | "calendar";
  activeLane?: string | null;
  enabled?: boolean;
}

export function useMultiplayerPresence({
  workspaceId,
  shareToken,
  view = "board",
  activeLane,
  enabled = true,
}: UseMultiplayerPresenceOptions) {
  const { user } = useAuth();
  const [collaborators, setCollaborators] = React.useState<CollaboratorPresence[]>([]);
  const collaboratorCountRef = React.useRef(0);
  const stoppedRef = React.useRef(false);

  React.useEffect(() => {
    stoppedRef.current = false;
  }, [workspaceId, shareToken, enabled]);

  // Stable anonymous client ID for capability-link viewers without accounts
  const anonIdRef = React.useRef<string>("");
  React.useEffect(() => {
    if (typeof window !== "undefined") {
      let stored = sessionStorage.getItem("syncshelf_anon_visitor_id");
      if (!stored) {
        stored = `anon_${Math.random().toString(36).substring(2, 10)}`;
        sessionStorage.setItem("syncshelf_anon_visitor_id", stored);
      }
      anonIdRef.current = stored;
    }
  }, []);

  const sendPing = React.useCallback(async () => {
    if (!enabled || stoppedRef.current || (!workspaceId && !shareToken)) return;

    try {
      const authHeaders = await getAuthHeaders();
      const endpoint = workspaceId
        ? `/api/workspaces/${encodeURIComponent(workspaceId)}/presence`
        : `/api/public/shares/${encodeURIComponent(shareToken!)}/presence`;

      const res = await fetch(endpoint, {
        method: "POST",
        headers: {
          ...authHeaders,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          view,
          activeLane: activeLane || null,
          anonId: anonIdRef.current,
        }),
      });

      if (res.status === 401 || res.status === 403 || res.status === 404 || res.status === 410) {
        stoppedRef.current = true;
        setCollaborators([]);
        return;
      }

      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.collaborators)) {
          setCollaborators(data.collaborators);
          const currentUid = user?.uid || anonIdRef.current;
          collaboratorCountRef.current = data.collaborators.filter(
            (c: CollaboratorPresence) => c.userId !== currentUid
          ).length;
        }
      }
    } catch {
      // Quietly ignore heartbeat errors
    }
  }, [enabled, workspaceId, shareToken, view, activeLane, user?.uid]);

  // Adaptive presence heartbeat:
  // - Only runs when enabled and tab is visible
  // - 30s when collaborators are active, backs off to 90s when alone to minimize serverless load
  React.useEffect(() => {
    if (!enabled || (!workspaceId && !shareToken)) {
      setCollaborators([]);
      return;
    }

    let timer: NodeJS.Timeout | null = null;
    let isMounted = true;

    const scheduleNext = () => {
      if (!isMounted || stoppedRef.current || document.visibilityState === "hidden") return;
      const delayMs = collaboratorCountRef.current > 0 ? 30000 : 90000;
      timer = setTimeout(runPing, delayMs);
    };

    const runPing = async () => {
      if (stoppedRef.current) return;
      if (document.visibilityState === "visible") {
        await sendPing();
      }
      scheduleNext();
    };

    runPing();

    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        if (timer) {
          clearTimeout(timer);
          timer = null;
        }
      } else if (document.visibilityState === "visible") {
        if (timer) {
          clearTimeout(timer);
          timer = null;
        }
        runPing();
      }
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      isMounted = false;
      if (timer) clearTimeout(timer);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [enabled, workspaceId, shareToken, sendPing]);

  // Filter out self so the avatar stack showcases other active collaborators
  const otherCollaborators = React.useMemo(() => {
    const currentUid = user?.uid || anonIdRef.current;
    return collaborators.filter((c) => c.userId !== currentUid);
  }, [collaborators, user?.uid]);

  return {
    allCollaborators: collaborators,
    otherCollaborators,
    refreshPresence: sendPing,
  };
}
