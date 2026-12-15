"use client";

import * as React from "react";
import {
  Settings,
  Shield,
  HardDrive,
  Check,
  User,
  Loader2,
  AlertCircle,
  FileCheck,
  Sparkles,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { ClaySwitch } from "@/components/ui/clay";
import { Workspace, useWorkspace } from "@/features/workspaces/workspace-context";
import { getAuthHeaders } from "@/features/auth/auth-helpers";
import { ClipboardItemType } from "@/lib/validation/item";
import {
  normalizeWorkspaceSettings,
  WorkspaceSettings,
} from "@/lib/validation/workspace";
import {
  getClientCachedData,
  setClientCachedData,
} from "@/lib/cache/client-cache";

interface WorkspaceSettingsViewProps {
  workspace: Workspace;
}

interface WorkspaceDetailsResponse {
  id: string;
  name: string;
  ownerUid: string;
  ownerDisplayName?: string;
  memberCount: number;
  role: "owner" | "editor" | "viewer";
  isOwner: boolean;
  settings?: WorkspaceSettings;
  createdAt: string;
  updatedAt: string;
  storage: {
    isConfigured: boolean;
    provider: string;
    bucketName: string;
    maxUploadSizeMb?: number;
    maxUploadSizeBytes: number;
    maxUploadSizeLabel: string;
    supportedCategories: string[];
  };
}

const SUPPORTED_TYPE_TOGGLES: {
  id: ClipboardItemType;
  label: string;
  formats: string;
}[] = [
  { id: "image", label: "Images", formats: "PNG, JPEG, GIF, WebP, SVG" },
  { id: "audio", label: "Audio", formats: "MP3, WAV, OGG, WebM, FLAC" },
  { id: "video", label: "Video", formats: "MP4, WebM, QuickTime, MKV" },
  {
    id: "file",
    label: "Documents & Files",
    formats: "PDF, TXT, MD, CSV, JSON, Office, ZIP",
  },
  { id: "text", label: "Text Notes", formats: "Plain text notes & quick clips" },
  { id: "code", label: "Code Snippets", formats: "Syntax-highlighted source code" },
  { id: "link", label: "Links", formats: "Web URLs & bookmarks" },
];

export function WorkspaceSettingsView({ workspace }: WorkspaceSettingsViewProps) {
  const { updateWorkspaceInState } = useWorkspace();
  const cacheKey = `settings_${workspace.id}`;
  const initialCache = React.useMemo(() => {
    return getClientCachedData<WorkspaceDetailsResponse>(cacheKey);
  }, [cacheKey]);

  const [details, setDetails] = React.useState<WorkspaceDetailsResponse | null>(
    initialCache
  );
  const [loading, setLoading] = React.useState(!initialCache);
  const [error, setError] = React.useState<string | null>(null);

  // Rename states
  const [nameInput, setNameInput] = React.useState(
    initialCache?.name || workspace.name
  );
  const [isRenaming, setIsRenaming] = React.useState(false);
  const [renameSuccess, setRenameSuccess] = React.useState(false);
  const [renameError, setRenameError] = React.useState<string | null>(null);

  // Storage & shelf visibility settings
  const initialSettings = React.useMemo(
    () =>
      normalizeWorkspaceSettings(
        initialCache?.settings || workspace.settings
      ),
    [initialCache?.settings, workspace.settings]
  );
  const [maxUploadMb, setMaxUploadMb] = React.useState<number>(
    initialSettings.maxUploadSizeMb
  );
  const [disabledTypes, setDisabledTypes] = React.useState<ClipboardItemType[]>(
    initialSettings.disabledTypes
  );
  const [savingStorage, setSavingStorage] = React.useState(false);
  const [storageSavedNotice, setStorageSavedNotice] = React.useState(false);
  const [storageError, setStorageError] = React.useState<string | null>(null);

  const isOwner = workspace.role === "owner";

  const detailsRef = React.useRef(details);
  detailsRef.current = details;
  const saveSliderTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(
    null
  );

  const fetchDetails = React.useCallback(async () => {
    if (!initialCache && !detailsRef.current) {
      setLoading(true);
    }
    setError(null);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch(`/api/workspaces/${workspace.id}`, { headers });
      if (res.ok) {
        const data: WorkspaceDetailsResponse = await res.json();
        const normalized = normalizeWorkspaceSettings(data.settings);
        setDetails(data);
        setNameInput(data.name);
        setMaxUploadMb(normalized.maxUploadSizeMb);
        setDisabledTypes(normalized.disabledTypes);
        updateWorkspaceInState(workspace.id, {
          name: data.name,
          ownerDisplayName: data.ownerDisplayName,
          settings: normalized,
        });
        setClientCachedData(cacheKey, data);
      } else {
        const errJson = await res.json().catch(() => ({}));
        setError(errJson.error || "Failed to fetch workspace details");
      }
    } catch (err: any) {
      setError(err.message || "Network error loading workspace settings");
    } finally {
      setLoading(false);
    }
  }, [workspace.id, cacheKey, initialCache, updateWorkspaceInState]);

  React.useEffect(() => {
    fetchDetails();
  }, [fetchDetails]);

  React.useEffect(() => {
    return () => {
      if (saveSliderTimerRef.current) clearTimeout(saveSliderTimerRef.current);
    };
  }, []);

  // Persist storage / shelf settings
  const persistStorageSettings = React.useCallback(
    async (
      nextSettings: WorkspaceSettings,
      prevSettings: WorkspaceSettings
    ) => {
      if (!isOwner) return;
      setSavingStorage(true);
      setStorageError(null);
      setStorageSavedNotice(false);

      // Optimistically apply to workspace context so board shelves & upload limits update instantly
      updateWorkspaceInState(workspace.id, { settings: nextSettings });
      setDetails((prev) => {
        if (!prev) return prev;
        const next: WorkspaceDetailsResponse = {
          ...prev,
          settings: nextSettings,
          storage: {
            ...prev.storage,
            maxUploadSizeMb: nextSettings.maxUploadSizeMb,
            maxUploadSizeBytes: nextSettings.maxUploadSizeMb * 1024 * 1024,
            maxUploadSizeLabel: `${nextSettings.maxUploadSizeMb} MB`,
          },
        };
        setClientCachedData(cacheKey, next);
        return next;
      });

      try {
        const headers = await getAuthHeaders();
        const res = await fetch(`/api/workspaces/${workspace.id}`, {
          method: "PATCH",
          headers: {
            ...headers,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            maxUploadSizeMb: nextSettings.maxUploadSizeMb,
            disabledTypes: nextSettings.disabledTypes,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data.error || "Failed to save storage settings.");
        }
        setStorageSavedNotice(true);
        setTimeout(() => setStorageSavedNotice(false), 2000);
      } catch (err: any) {
        // Rollback on failure
        setMaxUploadMb(prevSettings.maxUploadSizeMb);
        setDisabledTypes(prevSettings.disabledTypes);
        updateWorkspaceInState(workspace.id, { settings: prevSettings });
        setStorageError(err.message || "Failed to save storage settings.");
      } finally {
        setSavingStorage(false);
      }
    },
    [isOwner, workspace.id, cacheKey, updateWorkspaceInState]
  );

  // Handle slider change up to 25 MB
  const handleSliderChange = (nextMb: number) => {
    if (!isOwner) return;
    const prevSettings: WorkspaceSettings = {
      maxUploadSizeMb: maxUploadMb,
      disabledTypes,
    };
    setMaxUploadMb(nextMb);

    if (saveSliderTimerRef.current) {
      clearTimeout(saveSliderTimerRef.current);
    }
    saveSliderTimerRef.current = setTimeout(() => {
      persistStorageSettings(
        { maxUploadSizeMb: nextMb, disabledTypes },
        prevSettings
      );
    }, 300);
  };

  // Handle toggling a shelf/content type ON or OFF
  const handleToggleType = (typeId: ClipboardItemType, enabled: boolean) => {
    if (!isOwner) return;
    const prevSettings: WorkspaceSettings = {
      maxUploadSizeMb: maxUploadMb,
      disabledTypes,
    };
    const nextDisabled = enabled
      ? disabledTypes.filter((t) => t !== typeId)
      : Array.from(new Set([...disabledTypes, typeId]));

    setDisabledTypes(nextDisabled);
    persistStorageSettings(
      { maxUploadSizeMb: maxUploadMb, disabledTypes: nextDisabled },
      prevSettings
    );
  };

  // Handle Workspace Rename
  const handleRename = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOwner) return;

    const trimmed = nameInput.trim();
    if (trimmed.length < 2) {
      setRenameError("Workspace name must be at least 2 characters.");
      return;
    }
    if (trimmed.length > 50) {
      setRenameError("Workspace name must not exceed 50 characters.");
      return;
    }

    const previousName = details?.name || workspace.name;
    setIsRenaming(true);
    setRenameError(null);
    setRenameSuccess(false);

    // Instant optimistic rename on doer's screen
    updateWorkspaceInState(workspace.id, { name: trimmed });
    setDetails((prev) => {
      const next = prev ? { ...prev, name: trimmed } : null;
      if (next) setClientCachedData(cacheKey, next);
      return next;
    });
    setRenameSuccess(true);

    try {
      const headers = await getAuthHeaders();
      const res = await fetch(`/api/workspaces/${workspace.id}`, {
        method: "PATCH",
        headers: {
          ...headers,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ name: trimmed }),
      });

      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        throw new Error(data.error || "Failed to update workspace name.");
      }

      setTimeout(() => setRenameSuccess(false), 3000);
    } catch (err: any) {
      // Rollback on failure
      updateWorkspaceInState(workspace.id, { name: previousName });
      setDetails((prev) => {
        const next = prev ? { ...prev, name: previousName } : null;
        if (next) setClientCachedData(cacheKey, next);
        return next;
      });
      setRenameSuccess(false);
      setRenameError(err.message || "Failed to update workspace name.");
    } finally {
      setIsRenaming(false);
    }
  };

  if (loading && !details) {
    return (
      <div className="flex h-64 w-full items-center justify-center">
        <div className="flex flex-col items-center gap-2 text-muted-foreground">
          <Loader2 className="h-6 w-6 animate-spin text-primary" />
          <span className="text-xs">Loading workspace settings...</span>
        </div>
      </div>
    );
  }

  const ownerName =
    details?.ownerDisplayName ||
    workspace.ownerDisplayName ||
    "Workspace Owner";

  return (
    <div className="space-y-6 animate-in fade-in max-w-4xl pb-12">
      {/* Page Header */}
      <div className="pb-4 border-b border-border flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground flex items-center gap-2.5">
            <Settings className="h-6 w-6 text-primary" />
            <span>Workspace Settings</span>
          </h1>
          <p className="text-xs text-muted-foreground mt-1">
            Manage workspace name, upload limits, and which shelves appear on your board.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant="outline" className="text-xs font-mono capitalize px-2.5 py-0.5">
            Role: <span className="font-semibold text-primary ml-1">{workspace.role}</span>
          </Badge>
          {isOwner && (
            <Badge className="bg-primary/20 text-primary border-primary/30 text-[11px]">
              Owner Account
            </Badge>
          )}
        </div>
      </div>

      {error && (
        <div className="flex items-center gap-2 p-3 text-xs text-destructive bg-destructive/10 border border-destructive/20 rounded-lg">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* 1. General Settings */}
      <section className="clay-card p-5 sm:p-6 space-y-5">
        <div className="flex items-center justify-between border-b border-[#EDE5D9]/70 pb-3">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-[#F58B35]" />
            <h2 className="text-base font-bold text-[#24211F]">General Settings</h2>
          </div>
          <span className="text-[11px] text-[#817A72]">Workspace details</span>
        </div>

        <form onSubmit={handleRename} className="space-y-4">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[#24211F] flex items-center justify-between">
              <span>Workspace Name</span>
              {!isOwner && (
                <span className="text-[10px] text-[#817A72]">
                  (Read-only for {workspace.role}s)
                </span>
              )}
            </label>
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
              <input
                type="text"
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
                disabled={!isOwner || isRenaming}
                maxLength={50}
                placeholder="e.g. Acme Engineering Shelf"
                className="clay-inset max-w-md text-xs h-9 px-3.5 rounded-xl text-[#24211F] focus:outline-none focus:bg-[#FFFEFA]"
              />
              {isOwner && (
                <button
                  type="submit"
                  disabled={
                    isRenaming ||
                    nameInput.trim() === workspace.name ||
                    nameInput.trim().length < 2
                  }
                  className="clay-btn-primary h-9 px-4 text-xs font-bold shrink-0 cursor-pointer disabled:opacity-50"
                >
                  {isRenaming ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5 inline" />
                      Saving...
                    </>
                  ) : (
                    "Save Name"
                  )}
                </button>
              )}
            </div>
            {renameSuccess && (
              <p className="text-[11px] text-emerald-600 font-semibold animate-in fade-in flex items-center gap-1 mt-1">
                <Check className="h-3.5 w-3.5" /> Workspace name updated successfully.
              </p>
            )}
            {renameError && (
              <p className="text-[11px] text-[#EE624E] font-medium animate-in fade-in flex items-center gap-1 mt-1">
                <AlertCircle className="h-3.5 w-3.5" /> {renameError}
              </p>
            )}
          </div>
        </form>

        {/* Workspace Owner Name */}
        <div className="p-3.5 rounded-xl border border-[#EDE5D9] bg-[#FAF7F0]/70 space-y-1 max-w-md">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-[#817A72] flex items-center gap-1">
            <User className="h-3 w-3 text-[#F58B35]" /> Workspace Owner
          </div>
          <div className="text-sm font-semibold text-[#24211F] truncate">
            {ownerName}
          </div>
        </div>
      </section>

      {/* 2. File Storage & Shelf Controls */}
      <section className="clay-card p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EDE5D9]/70 pb-3">
          <div className="flex items-center gap-2">
            <HardDrive className="h-4 w-4 text-[#F58B35]" />
            <h2 className="text-base font-bold text-[#24211F]">File Storage &amp; Shelves</h2>
          </div>
          <div className="flex items-center gap-2">
            {savingStorage && (
              <span className="inline-flex items-center gap-1 text-[11px] text-[#817A72]">
                <Loader2 className="h-3 w-3 animate-spin" /> Saving...
              </span>
            )}
            {storageSavedNotice && !savingStorage && (
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-600">
                <Check className="h-3.5 w-3.5" /> Saved
              </span>
            )}
            <Badge
              variant={details?.storage.isConfigured ? "outline" : "destructive"}
              className="text-[10px] tracking-wider uppercase font-mono px-2 py-0.5"
            >
              {details?.storage.isConfigured ? "Active" : "Unconfigured"}
            </Badge>
          </div>
        </div>

        {storageError && (
          <div className="flex items-center gap-2 p-2.5 text-xs text-[#D94F3C] bg-[#EE624E]/10 border border-[#EE624E]/25 rounded-xl">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{storageError}</span>
          </div>
        )}

        {/* Max Upload Size Scroll / Slider (1 MB to 25 MB) */}
        <div className="p-4 rounded-2xl bg-[#FAF7F0] border border-[#EDE5D9] space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="text-xs font-bold text-[#24211F]">
                Maximum File Size on Board
              </div>
              <p className="text-[11px] text-[#817A72] mt-0.5">
                {isOwner
                  ? "Slide to set the maximum upload size per file (up to 25 MB)."
                  : "Configured by the workspace owner."}
              </p>
            </div>
            <div className="px-3 py-1 rounded-full bg-[#FFFEFA] border border-[#EDE5D9] font-mono text-xs font-bold text-[#F58B35] shrink-0 shadow-2xs">
              {maxUploadMb} MB
            </div>
          </div>

          <div className="space-y-1.5">
            <input
              type="range"
              min={1}
              max={25}
              step={1}
              value={maxUploadMb}
              disabled={!isOwner}
              onChange={(e) => handleSliderChange(Number(e.target.value))}
              aria-label="Maximum upload size in MB"
              className="w-full accent-[#F58B35] cursor-pointer disabled:cursor-not-allowed disabled:opacity-60"
            />
            <div className="flex items-center justify-between text-[10px] font-mono text-[#817A72]">
              <span>1 MB</span>
              <span>10 MB</span>
              <span>25 MB</span>
            </div>
          </div>
        </div>

        {/* Supported Types & Shelf Visibility Toggles */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <div className="text-xs font-bold text-[#24211F] flex items-center gap-1.5">
              <FileCheck className="h-3.5 w-3.5 text-[#F58B35]" />
              <span>Supported Types &amp; Board Shelves</span>
            </div>
            <span className="text-[11px] text-[#817A72]">
              {isOwner
                ? "Turn off any type to hide its shelf from the board"
                : "Admin controlled"}
            </span>
          </div>

          <div className="divide-y divide-[#EDE5D9]/80 rounded-2xl border border-[#EDE5D9] bg-[#FFFEFA] overflow-hidden">
            {SUPPORTED_TYPE_TOGGLES.map((entry) => {
              const isEnabled = !disabledTypes.includes(entry.id);
              return (
                <div
                  key={entry.id}
                  className="flex items-center justify-between gap-3 px-4 py-3"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-[#24211F]">
                      {entry.label}
                    </div>
                    <div className="text-[11px] text-[#817A72] truncate">
                      {entry.formats}
                    </div>
                  </div>
                  <ClaySwitch
                    checked={isEnabled}
                    disabled={!isOwner}
                    onChange={(checked) => handleToggleType(entry.id, checked)}
                  />
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* 3. Workspace Rules */}
      <section className="clay-card p-5 space-y-1.5">
        <div className="text-xs font-bold text-[#24211F] flex items-center gap-1.5">
          <Shield className="h-4 w-4 text-[#F58B35]" /> Workspace Rules
        </div>
        <p className="text-xs text-[#817A72]">Something is cooking up</p>
      </section>
    </div>
  );
}
