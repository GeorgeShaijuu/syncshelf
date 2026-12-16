"use client";

import * as React from "react";
import { collection, doc, onSnapshot } from "firebase/firestore";
import { useAuth } from "@/features/auth/auth-context";
import { getAuthHeaders } from "@/features/auth/auth-helpers";
import { getFirestoreDb } from "@/lib/firebase/client";
import { normalizeWorkspaceSettings, WorkspaceSettings } from "@/lib/validation/workspace";
import {
  getClientCachedData,
  setClientCachedData,
} from "@/lib/cache/client-cache";
import { enqueueAsyncSync } from "@/lib/sync/async-sync-queue";

export interface Workspace {
  id: string;
  name: string;
  ownerUid: string;
  ownerDisplayName?: string;
  role: "owner" | "editor" | "viewer";
  memberCount: number;
  hasActiveShare?: boolean;
  isOwner: boolean;
  settings?: WorkspaceSettings;
  createdAt?: string | null;
}

interface WorkspaceContextType {
  workspaces: Workspace[];
  activeWorkspace: Workspace | null;
  loading: boolean;
  createWorkspace: (name: string) => Promise<Workspace>;
  selectWorkspace: (workspaceId: string) => void;
  updateWorkspaceInState: (workspaceId: string, updates: Partial<Workspace>) => void;
  refreshWorkspaces: () => Promise<void>;
}

const WorkspaceContext = React.createContext<WorkspaceContextType | undefined>(undefined);
const ACTIVE_WS_STORAGE_KEY = "syncshelf_active_workspace_id";

export function WorkspaceProvider({ children }: { children: React.ReactNode }) {
  const { user, isAuthenticated } = useAuth();
  const [workspaces, setWorkspaces] = React.useState<Workspace[]>([]);
  const [activeWorkspace, setActiveWorkspace] = React.useState<Workspace | null>(null);
  const [loading, setLoading] = React.useState(true);

  const activeWorkspaceId = activeWorkspace?.id || null;

  const persistWorkspaces = React.useCallback(
    (uid: string, list: Workspace[]) => {
      setClientCachedData(`workspaces_${uid}`, list);
    },
    []
  );

  const resolveActive = React.useCallback(
    (list: Workspace[], prev: Workspace | null): Workspace | null => {
      if (list.length === 0) return null;
      if (prev) {
        const matchedPrev = list.find((w) => w.id === prev.id);
        if (matchedPrev) return matchedPrev;
      }
      if (typeof window !== "undefined") {
        try {
          const savedId = window.localStorage.getItem(ACTIVE_WS_STORAGE_KEY);
          if (savedId) {
            const matchedSaved = list.find((w) => w.id === savedId);
            if (matchedSaved) return matchedSaved;
          }
        } catch {}
      }
      return list[0];
    },
    []
  );

  const fetchWorkspaces = React.useCallback(async () => {
    if (!user) {
      setWorkspaces([]);
      setActiveWorkspace(null);
      setLoading(false);
      return;
    }

    const cacheKey = `workspaces_${user.uid}`;
    const cached = getClientCachedData<Workspace[]>(cacheKey);
    if (cached && cached.length > 0) {
      setWorkspaces(cached);
      setActiveWorkspace((prev) => resolveActive(cached, prev));
      setLoading(false);
    } else {
      setLoading(true);
    }

    // Storage-first: execute server workspace list check asynchronously at most once per minute
    await enqueueAsyncSync(
      cacheKey,
      user.uid,
      async () => {
        const headers = await getAuthHeaders();
        const res = await fetch("/api/workspaces", { headers });
        if (res.ok) {
          const data = await res.json();
          const list: Workspace[] = data.workspaces || [];
          setWorkspaces(list);
          persistWorkspaces(user.uid, list);
          setActiveWorkspace((prev) => resolveActive(list, prev));
        }
      },
      { minIntervalMs: 60_000, force: !cached || cached.length === 0 }
    );
    setLoading(false);
  }, [user, persistWorkspaces, resolveActive]);

  React.useEffect(() => {
    if (isAuthenticated && user) {
      fetchWorkspaces();
    } else {
      setWorkspaces([]);
      setActiveWorkspace(null);
      setLoading(false);
    }
  }, [isAuthenticated, user, fetchWorkspaces]);

  // Real-time Firestore listener on the user's workspaceMemberships index
  // Instantly reflects role changes (editor <-> viewer), joins, removals, and renames
  React.useEffect(() => {
    if (!isAuthenticated || !user) return;
    const db = getFirestoreDb();
    if (!db) return;

    let isFirstSnapshot = true;
    const membershipsCol = collection(db, "users", user.uid, "workspaceMemberships");

    const unsub = onSnapshot(
      membershipsCol,
      (snapshot) => {
        if (isFirstSnapshot && snapshot.empty) {
          isFirstSnapshot = false;
          return;
        }
        isFirstSnapshot = false;

        const membershipMap = new Map<string, any>();
        for (const d of snapshot.docs) {
          const data = d.data();
          const wsId = data.workspaceId || d.id;
          membershipMap.set(wsId, data);
        }

        setWorkspaces((prevList) => {
          const prevMap = new Map(prevList.map((w) => [w.id, w]));
          const nextList: Workspace[] = [];

          for (const [wsId, mData] of membershipMap.entries()) {
            const existing = prevMap.get(wsId);
            const resolvedOwnerUid = mData.ownerUid || existing?.ownerUid || wsId;
            const role = (
              resolvedOwnerUid === user.uid
                ? "owner"
                : mData.role || existing?.role || "viewer"
            ) as "owner" | "editor" | "viewer";
            nextList.push({
              id: wsId,
              name: mData.workspaceName || existing?.name || "Workspace",
              ownerUid: resolvedOwnerUid,
              ownerDisplayName: existing?.ownerDisplayName,
              role,
              memberCount: existing?.memberCount ?? 1,
              hasActiveShare: existing?.hasActiveShare,
              isOwner: role === "owner",
              settings: existing?.settings,
              createdAt: existing?.createdAt ?? null,
            });
          }

          persistWorkspaces(user.uid, nextList);
          setActiveWorkspace((prevActive) => resolveActive(nextList, prevActive));
          return nextList;
        });
      },
      (err) => {
        console.warn("[SyncShelf] Membership listener notice:", err?.message || err);
      }
    );

    return () => unsub();
  }, [isAuthenticated, user, persistWorkspaces, resolveActive]);

  // Real-time Firestore listeners on the active workspace doc and member doc
  // Instantly syncs workspace rename, hasActiveShare, memberCount, and authoritative role
  React.useEffect(() => {
    if (!isAuthenticated || !user || !activeWorkspaceId) return;
    const db = getFirestoreDb();
    if (!db) return;

    const wsRef = doc(db, "workspaces", activeWorkspaceId);
    const memberRef = doc(db, "workspaces", activeWorkspaceId, "members", user.uid);

    const applyPatch = (updates: Partial<Workspace>) => {
      setWorkspaces((prev) => {
        const next = prev.map((w) => (w.id === activeWorkspaceId ? { ...w, ...updates } : w));
        persistWorkspaces(user.uid, next);
        return next;
      });
      setActiveWorkspace((prev) =>
        prev && prev.id === activeWorkspaceId ? { ...prev, ...updates } : prev
      );
    };

    const unsubWs = onSnapshot(
      wsRef,
      (snap) => {
        if (!snap.exists()) return;
        const data = snap.data();
        const isAuthoritativeOwner = data.ownerUid === user.uid;
        applyPatch({
          name: data.name || "Workspace",
          ownerUid: data.ownerUid || activeWorkspaceId,
          ...(isAuthoritativeOwner ? { role: "owner", isOwner: true } : {}),
          ...(data.ownerDisplayName ? { ownerDisplayName: data.ownerDisplayName } : {}),
          memberCount: typeof data.memberCount === "number" ? data.memberCount : 1,
          hasActiveShare: Boolean(data.hasActiveShare),
          settings: normalizeWorkspaceSettings(data.settings),
        });
      },
      () => {}
    );

    const unsubMember = onSnapshot(
      memberRef,
      (snap) => {
        if (!snap.exists() || snap.data()?.status !== "active") {
          setWorkspaces((prev) => {
            const next = prev.filter((w) => w.id !== activeWorkspaceId);
            persistWorkspaces(user.uid, next);
            setActiveWorkspace((curr) =>
              curr && curr.id === activeWorkspaceId ? resolveActive(next, null) : curr
            );
            return next;
          });
          return;
        }
        const mData = snap.data();
        const role = (mData.role || "viewer") as "owner" | "editor" | "viewer";
        applyPatch({
          role,
          isOwner: role === "owner",
        });
      },
      () => {}
    );

    return () => {
      unsubWs();
      unsubMember();
    };
  }, [isAuthenticated, user, activeWorkspaceId, persistWorkspaces, resolveActive]);

  const createWorkspace = React.useCallback(
    async (name: string): Promise<Workspace> => {
      const headers = await getAuthHeaders();
      const res = await fetch("/api/workspaces", {
        method: "POST",
        headers: {
          ...headers,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ name }),
      });

      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.error || "Failed to create workspace.");
      }

      const created: Workspace = {
        ...data,
        isOwner: true,
      };

      setWorkspaces((prev) => {
        const next = prev.some((w) => w.id === created.id) ? prev : [...prev, created];
        if (user) persistWorkspaces(user.uid, next);
        return next;
      });
      setActiveWorkspace(created);
      if (typeof window !== "undefined") {
        try {
          window.localStorage.setItem(ACTIVE_WS_STORAGE_KEY, created.id);
        } catch {}
      }
      return created;
    },
    [user, persistWorkspaces]
  );

  const selectWorkspace = React.useCallback(
    (workspaceId: string) => {
      const found = workspaces.find((w) => w.id === workspaceId);
      if (found) {
        setActiveWorkspace(found);
        if (typeof window !== "undefined") {
          try {
            window.localStorage.setItem(ACTIVE_WS_STORAGE_KEY, found.id);
          } catch {}
        }
      }
    },
    [workspaces]
  );

  const updateWorkspaceInState = React.useCallback(
    (workspaceId: string, updates: Partial<Workspace>) => {
      setWorkspaces((prev) => {
        const next = prev.map((w) => (w.id === workspaceId ? { ...w, ...updates } : w));
        if (user) persistWorkspaces(user.uid, next);
        return next;
      });
      setActiveWorkspace((prev) =>
        prev && prev.id === workspaceId ? { ...prev, ...updates } : prev
      );
    },
    [user, persistWorkspaces]
  );

  const value = React.useMemo<WorkspaceContextType>(
    () => ({
      workspaces,
      activeWorkspace,
      loading,
      createWorkspace,
      selectWorkspace,
      updateWorkspaceInState,
      refreshWorkspaces: fetchWorkspaces,
    }),
    [workspaces, activeWorkspace, loading, createWorkspace, selectWorkspace, updateWorkspaceInState, fetchWorkspaces]
  );

  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}

export function useWorkspace(): WorkspaceContextType {
  const context = React.useContext(WorkspaceContext);
  if (!context) {
    throw new Error("useWorkspace must be used within a WorkspaceProvider");
  }
  return context;
}
