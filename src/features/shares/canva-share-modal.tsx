"use client";

import * as React from "react";
import {
  Share2,
  X,
  Copy,
  Check,
  Lock,
  Globe,
  UserPlus,
  ExternalLink,
  RefreshCw,
  Loader2,
  AlertTriangle,
  Layers,
  Calendar,
  Sparkles,
  ShieldCheck,
  Edit3,
  Eye,
} from "lucide-react";
import { Workspace, useWorkspace } from "@/features/workspaces/workspace-context";
import { getAuthHeaders } from "@/features/auth/auth-helpers";
import { SharePermission } from "@/lib/validation/share";
import {
  getClientCachedData,
  setClientCachedData,
  invalidateClientCache,
} from "@/lib/cache/client-cache";
import { cn } from "@/lib/utils";

export interface CanvaSharePerson {
  id: string;
  uid?: string;
  email?: string;
  displayName: string;
  avatarUrl?: string | null;
  role: "owner" | "editor" | "viewer";
  source: "owner" | "invited" | "member" | "public_link";
  joined: boolean;
}

export interface CanvaShareState {
  share: {
    id: string;
    url: string | null;
    hasRecoverableUrl: boolean;
    scope: "workspace" | "board" | "calendar";
    accessMode: "public" | "specific_people";
    allowPublicEditing: boolean;
    defaultPermission: SharePermission;
    invitedRecipients: Array<{
      email: string;
      permission: SharePermission;
      addedAt: string;
    }>;
    status: string;
    viewCount: number;
    createdAt: string;
  } | null;
  workspace: {
    id: string;
    name: string;
    myRole: string;
  };
  people: CanvaSharePerson[];
}

interface CanvaShareModalProps {
  isOpen: boolean;
  workspace: Workspace;
  onClose: () => void;
}

export function CanvaShareModal({
  isOpen,
  workspace,
  onClose,
}: CanvaShareModalProps) {
  const isOwner = workspace.role === "owner" || workspace.isOwner;
  const { updateWorkspaceInState } = useWorkspace();
  const shareCacheKey = `ws_share_${workspace.id}`;

  const [data, setData] = React.useState<CanvaShareState | null>(() =>
    getClientCachedData<CanvaShareState>(shareCacheKey, 5 * 60 * 1000)
  );
  const [loading, setLoading] = React.useState(() => !data);
  const [saving, setSaving] = React.useState(false);
  const [resetting, setResetting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [statusNotice, setStatusNotice] = React.useState<string | null>(null);

  // Add person form state
  const [inviteEmail, setInviteEmail] = React.useState("");
  const [invitePermission, setInvitePermission] = React.useState<SharePermission>("editor");
  const [addingPerson, setAddingPerson] = React.useState(false);

  // Copy button feedback
  const [copied, setCopied] = React.useState(false);

  const dataRef = React.useRef(data);
  dataRef.current = data;

  const commitShareData = React.useCallback(
    (next: CanvaShareState) => {
      setData(next);
      setClientCachedData(shareCacheKey, next);
      if (next.share) {
        const hasActiveShare =
          next.share.accessMode === "public" ||
          (next.share.invitedRecipients?.length ?? 0) > 0;
        updateWorkspaceInState(workspace.id, { hasActiveShare });
      }
    },
    [shareCacheKey, updateWorkspaceInState, workspace.id]
  );

  const loadShareState = React.useCallback(async () => {
    const cached = getClientCachedData<CanvaShareState>(shareCacheKey, 5 * 60 * 1000);
    if (cached) {
      setData(cached);
      setLoading(false);
    } else if (!dataRef.current) {
      setLoading(true);
    }
    setError(null);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch(`/api/workspaces/${workspace.id}/share`, {
        headers,
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || "Failed to load share settings");
      }
      commitShareData(json);
    } catch (err: any) {
      if (!dataRef.current) {
        setError(err.message || "Unable to load share settings.");
      }
    } finally {
      setLoading(false);
    }
  }, [workspace.id, shareCacheKey, commitShareData]);

  React.useEffect(() => {
    if (isOpen) {
      loadShareState();
    } else {
      setStatusNotice(null);
      setError(null);
      setCopied(false);
    }
  }, [isOpen, loadShareState]);

  // Close on Escape
  React.useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const showNotice = (msg: string) => {
    setStatusNotice(msg);
    setTimeout(() => {
      setStatusNotice((prev) => (prev === msg ? null : prev));
    }, 3000);
  };

  const patchShare = async (
    payload: Record<string, any>,
    noticeMessage?: string,
    optimisticUpdater?: (prev: CanvaShareState) => CanvaShareState
  ) => {
    const previousData = dataRef.current;
    setError(null);

    if (previousData && optimisticUpdater) {
      commitShareData(optimisticUpdater(previousData));
    }
    if (noticeMessage) showNotice(noticeMessage);

    setSaving(true);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch(`/api/workspaces/${workspace.id}/share`, {
        method: "PATCH",
        headers: {
          ...headers,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || "Failed to update sharing settings");
      }
      commitShareData(json);
      if (payload.updateMemberRole || payload.removeCollaboratorUid || payload.addRecipient || payload.updateRecipient) {
        invalidateClientCache(`team_${workspace.id}`);
      }
    } catch (err: any) {
      if (previousData && optimisticUpdater) {
        commitShareData(previousData);
      }
      setError(err.message || "Update failed");
    } finally {
      setSaving(false);
    }
  };

  const handleAddPerson = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = inviteEmail.trim().toLowerCase();
    if (!cleanEmail) return;

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(cleanEmail)) {
      setError("Please enter a valid email address.");
      return;
    }

    const chosenPerm = invitePermission;
    setInviteEmail("");
    setAddingPerson(true);
    setError(null);

    await patchShare(
      {
        addRecipient: {
          email: cleanEmail,
          permission: chosenPerm,
        },
      },
      `Added ${cleanEmail} as ${chosenPerm === "editor" ? "Editor" : "Viewer"}`,
      (prev) => {
        const existingIdx = prev.people.findIndex(
          (p) => p.email?.toLowerCase() === cleanEmail
        );
        const nextPeople =
          existingIdx >= 0
            ? prev.people.map((p, idx) =>
                idx === existingIdx ? { ...p, role: chosenPerm } : p
              )
            : [
                ...prev.people,
                {
                  id: `invited_${cleanEmail}`,
                  email: cleanEmail,
                  displayName: cleanEmail.split("@")[0] || cleanEmail,
                  avatarUrl: null,
                  role: chosenPerm,
                  source: "invited" as const,
                  joined: false,
                },
              ];

        const prevRecipients = prev.share?.invitedRecipients || [];
        const recIdx = prevRecipients.findIndex(
          (r) => r.email.toLowerCase() === cleanEmail
        );
        const nextRecipients =
          recIdx >= 0
            ? prevRecipients.map((r, idx) =>
                idx === recIdx ? { ...r, permission: chosenPerm } : r
              )
            : [
                ...prevRecipients,
                {
                  email: cleanEmail,
                  permission: chosenPerm,
                  addedAt: new Date().toISOString(),
                },
              ];

        return {
          ...prev,
          people: nextPeople,
          share: prev.share
            ? { ...prev.share, invitedRecipients: nextRecipients }
            : prev.share,
        };
      }
    );
    setAddingPerson(false);
  };

  const handlePersonRoleChange = async (
    person: CanvaSharePerson,
    nextAction: "editor" | "viewer" | "remove"
  ) => {
    if (person.role === "owner") return;

    if (nextAction === "remove") {
      if (person.source === "invited" && person.email) {
        const targetEmail = person.email.toLowerCase();
        await patchShare(
          { removeRecipientEmail: person.email },
          `Removed ${person.email}`,
          (prev) => ({
            ...prev,
            people: prev.people.filter((p) => p.id !== person.id),
            share: prev.share
              ? {
                  ...prev.share,
                  invitedRecipients: prev.share.invitedRecipients.filter(
                    (r) => r.email.toLowerCase() !== targetEmail
                  ),
                }
              : prev.share,
          })
        );
      } else if (person.uid) {
        await patchShare(
          { removeCollaboratorUid: person.uid },
          `Removed ${person.displayName}`,
          (prev) => ({
            ...prev,
            people: prev.people.filter((p) => p.id !== person.id),
          })
        );
      }
      return;
    }

    // Update role optimistically on the doer's screen
    const applyOptimisticRole = (prev: CanvaShareState): CanvaShareState => ({
      ...prev,
      people: prev.people.map((p) =>
        p.id === person.id ? { ...p, role: nextAction } : p
      ),
      share: prev.share
        ? {
            ...prev.share,
            invitedRecipients: person.email
              ? prev.share.invitedRecipients.map((r) =>
                  r.email.toLowerCase() === person.email!.toLowerCase()
                    ? { ...r, permission: nextAction }
                    : r
                )
              : prev.share.invitedRecipients,
          }
        : prev.share,
    });

    if (person.source === "invited" && person.email) {
      await patchShare(
        {
          updateRecipient: {
            email: person.email,
            permission: nextAction,
          },
        },
        `Updated ${person.displayName} to ${nextAction === "editor" ? "Can edit" : "Can view"}`,
        applyOptimisticRole
      );
    } else if (person.uid) {
      await patchShare(
        {
          updateMemberRole: {
            uid: person.uid,
            role: nextAction,
          },
        },
        `Updated ${person.displayName} to ${nextAction === "editor" ? "Can edit" : "Can view"}`,
        applyOptimisticRole
      );
    }
  };

  const handleResetLink = async () => {
    if (
      !window.confirm(
        "Reset this share link? The previous link URL will stop working immediately, and a new link will be generated while keeping your people list."
      )
    ) {
      return;
    }

    setResetting(true);
    setError(null);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch(`/api/workspaces/${workspace.id}/share`, {
        method: "POST",
        headers: {
          ...headers,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ action: "regenerate" }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || "Failed to reset link");
      }
      commitShareData(json);
      showNotice("New share link generated. Previous link deactivated.");
    } catch (err: any) {
      setError(err.message || "Failed to reset link");
    } finally {
      setResetting(false);
    }
  };

  const handleCopyLink = () => {
    const url = data?.share?.url;
    if (!url) return;
    if (navigator?.clipboard?.writeText) {
      navigator.clipboard.writeText(url).then(() => {
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      });
    }
  };

  const share = data?.share;
  const people = data?.people || [];

  const editorCount = people.filter((p) => p.role === "editor").length;
  const viewerCount = people.filter((p) => p.role === "viewer").length;

  const isPublic = share?.accessMode === "public";
  const allowPublicEdit = Boolean(share?.allowPublicEditing);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#24211F]/35 backdrop-blur-xs p-4 overflow-y-auto animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-3xl border border-[#EDE5D9] bg-[#FFFEFA] shadow-[0_24px_60px_rgba(36,33,31,0.18),0_4px_16px_rgba(36,33,31,0.06),inset_0_1px_1px_rgba(255,255,255,1)] overflow-hidden my-auto animate-in zoom-in-95 duration-150 select-none"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#EDE5D9] bg-gradient-to-b from-[#FFFDF9] to-[#FAF7F0]/60">
          <div className="flex items-center gap-3 min-w-0">
            <div className="h-9 w-9 rounded-2xl bg-gradient-to-b from-[#FFE4D0] to-[#FFD5BA] border border-[#F5C6A3] text-[#F58B35] flex items-center justify-center shrink-0 shadow-xs">
              <Share2 className="h-4 w-4 stroke-[2.2]" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-extrabold text-[#24211F] tracking-tight truncate">
                Share &ldquo;{workspace.name}&rdquo;
              </h2>
              <p className="text-[11px] text-[#817A72] truncate">
                One persistent link &bull; Manage editors &amp; viewers in real time
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close Share dialog"
            className="h-8 w-8 rounded-full flex items-center justify-center text-[#817A72] hover:text-[#24211F] hover:bg-[#F5EFE5] transition-colors cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Modal Body */}
        {loading ? (
          <div className="py-16 flex flex-col items-center justify-center gap-3 text-xs text-[#817A72]">
            <Loader2 className="h-6 w-6 animate-spin text-[#F58B35]" />
            <span>Loading share settings...</span>
          </div>
        ) : (
          <div className="p-6 space-y-5">
            {/* Alerts */}
            {error && (
              <div className="rounded-2xl border border-[#EE624E]/25 bg-[#EE624E]/10 px-3.5 py-2.5 text-xs text-[#D94F3C] flex items-center gap-2 font-medium">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {statusNotice && !error && (
              <div className="rounded-2xl border border-emerald-500/25 bg-emerald-500/10 px-3.5 py-2 text-xs text-emerald-700 flex items-center gap-2 font-medium animate-in fade-in duration-150">
                <Check className="h-3.5 w-3.5 shrink-0" />
                <span>{statusNotice}</span>
              </div>
            )}

            {/* 1. Add People Input (Owner Only) */}
            {isOwner && (
              <form onSubmit={handleAddPerson} className="space-y-2">
                <div className="flex items-center gap-2">
                  <div className="relative flex-1 flex items-center rounded-2xl border border-[#E6DDD0] bg-[#FAF7F0] focus-within:bg-white focus-within:border-[#F58B35]/70 transition-all shadow-[inset_0_1px_2px_rgba(36,33,31,0.03)]">
                    <UserPlus className="h-3.5 w-3.5 text-[#9C9286] ml-3 shrink-0" />
                    <input
                      type="email"
                      placeholder="Add people by email address..."
                      value={inviteEmail}
                      onChange={(e) => setInviteEmail(e.target.value)}
                      disabled={addingPerson || saving}
                      className="w-full h-10 px-2.5 bg-transparent text-xs font-medium text-[#24211F] placeholder:text-[#AAA197] focus:outline-none select-text"
                    />
                    <div className="pr-1.5 shrink-0">
                      <select
                        value={invitePermission}
                        onChange={(e) =>
                          setInvitePermission(e.target.value as SharePermission)
                        }
                        aria-label="Permission role for invited person"
                        className="h-7 rounded-xl bg-white border border-[#EDE5D9] px-2 text-[11px] font-bold text-[#24211F] focus:outline-none cursor-pointer shadow-2xs"
                      >
                        <option value="editor">Can edit</option>
                        <option value="viewer">Can view</option>
                      </select>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={addingPerson || saving || !inviteEmail.trim()}
                    className="clay-btn-primary h-10 px-4 text-xs font-bold shrink-0 disabled:opacity-50 disabled:pointer-events-none flex items-center gap-1.5 cursor-pointer"
                  >
                    {addingPerson ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <span>Add</span>
                    )}
                  </button>
                </div>
              </form>
            )}

            {/* 2. People with Access Section */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-[#24211F]">
                  People with access
                </span>
                <div className="flex items-center gap-1.5 text-[10px] font-bold">
                  {editorCount > 0 && (
                    <span className="px-2 py-0.5 rounded-full bg-[#FFE4D0] text-[#D46320] border border-[#F5C6A3]/60">
                      {editorCount} {editorCount === 1 ? "Editor" : "Editors"}
                    </span>
                  )}
                  {viewerCount > 0 && (
                    <span className="px-2 py-0.5 rounded-full bg-[#F5EFE5] text-[#736B63] border border-[#EDE5D9]">
                      {viewerCount} {viewerCount === 1 ? "Viewer" : "Viewers"}
                    </span>
                  )}
                </div>
              </div>

              <div className="max-h-48 overflow-y-auto space-y-1.5 pr-1 scrollbar-thin">
                {people.map((person) => {
                  const initial = (person.displayName || person.email || "U")
                    .charAt(0)
                    .toUpperCase();
                  const isPersonOwner = person.role === "owner";

                  return (
                    <div
                      key={person.id}
                      className="flex items-center justify-between gap-3 px-3 py-2 rounded-2xl bg-[#FAF7F0]/80 border border-[#EDE5D9]/80 hover:bg-[#FAF7F0] transition-colors"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        {person.avatarUrl ? (
                          /* eslint-disable-next-line @next/next/no-img-element */
                          <img
                            src={person.avatarUrl}
                            alt={person.displayName}
                            className="h-8 w-8 rounded-full object-cover border border-[#EDE5D9] shrink-0"
                          />
                        ) : (
                          <div
                            className={cn(
                              "h-8 w-8 rounded-full flex items-center justify-center text-xs font-bold shrink-0 shadow-2xs",
                              isPersonOwner
                                ? "bg-gradient-to-tr from-[#F58B35] to-[#EE624E] text-white"
                                : person.role === "editor"
                                ? "bg-[#FFE4D0] text-[#D46320] border border-[#F5C6A3]"
                                : "bg-[#EFEAE2] text-[#736B63] border border-[#DFD5C5]"
                            )}
                          >
                            {initial}
                          </div>
                        )}

                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="text-xs font-bold text-[#24211F] truncate">
                              {person.displayName}
                            </span>
                            {!person.joined && person.source === "invited" && (
                              <span className="text-[9.5px] font-semibold px-1.5 py-0.2 rounded-full bg-[#F5EFE5] text-[#817A72]">
                                Invited
                              </span>
                            )}
                            {person.source === "public_link" && (
                              <span className="text-[9.5px] font-semibold px-1.5 py-0.2 rounded-full bg-[#FFE4D0]/60 text-[#A65E26]">
                                Via link
                              </span>
                            )}
                          </div>
                          {person.email && (
                            <p className="text-[11px] text-[#817A72] truncate">
                              {person.email}
                            </p>
                          )}
                        </div>
                      </div>

                      {/* Role indicator / dropdown */}
                      <div className="shrink-0">
                        {isPersonOwner ? (
                          <span className="text-[11px] font-bold text-[#817A72] px-2.5 py-1 rounded-xl bg-[#F5EFE5]">
                            Owner
                          </span>
                        ) : isOwner ? (
                          <select
                            value={person.role}
                            onChange={(e) =>
                              handlePersonRoleChange(
                                person,
                                e.target.value as "editor" | "viewer" | "remove"
                              )
                            }
                            aria-label={`Access role for ${person.displayName}`}
                            className={cn(
                              "h-7 rounded-xl border px-2 text-[11px] font-bold focus:outline-none cursor-pointer transition-colors",
                              person.role === "editor"
                                ? "bg-[#FFE4D0]/70 border-[#F5C6A3] text-[#C4581B]"
                                : "bg-white border-[#EDE5D9] text-[#524B43]"
                            )}
                          >
                            <option value="editor">Can edit</option>
                            <option value="viewer">Can view</option>
                            <option value="remove">Remove access</option>
                          </select>
                        ) : (
                          <span className="text-[11px] font-semibold text-[#736B63] px-2.5 py-1 rounded-xl bg-white border border-[#EDE5D9]">
                            {person.role === "editor" ? "Can edit" : "Can view"}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* 3. Collaboration Link Section (Canva style - Always visible!) */}
            {share && (
              <div className="pt-4 border-t border-[#EDE5D9] space-y-3.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-[#24211F]">
                    Collaboration link
                  </span>

                  {/* Scope Pill Switcher */}
                  {isOwner && (
                    <div className="flex items-center gap-1 bg-[#F5EFE5] p-0.5 rounded-xl border border-[#EDE5D9]">
                      {[
                        { id: "workspace", label: "Both", icon: Sparkles },
                        { id: "board", label: "Board", icon: Layers },
                        { id: "calendar", label: "Calendar", icon: Calendar },
                      ].map((opt) => {
                        const Icon = opt.icon;
                        const active = share.scope === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() =>
                              patchShare(
                                { scope: opt.id },
                                `Link scope updated to ${
                                  opt.id === "workspace"
                                    ? "Board + Calendar"
                                    : opt.id === "board"
                                    ? "Board only"
                                    : "Calendar only"
                                }`,
                                (prev) => ({
                                  ...prev,
                                  share: prev.share
                                    ? {
                                        ...prev.share,
                                        scope: opt.id as "workspace" | "board" | "calendar",
                                      }
                                    : prev.share,
                                })
                              )
                            }
                            className={cn(
                              "px-2 py-1 rounded-lg text-[10.5px] font-bold flex items-center gap-1 transition-all cursor-pointer",
                              active
                                ? "bg-white text-[#24211F] shadow-2xs"
                                : "text-[#817A72] hover:text-[#24211F]"
                            )}
                          >
                            <Icon className="h-3 w-3 text-[#F58B35]" />
                            <span>{opt.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Access Mode + Public Edit Toggle Row */}
                <div className="flex items-center justify-between gap-2 p-3 rounded-2xl bg-[#FAF7F0] border border-[#EDE5D9]">
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={cn(
                        "h-9 w-9 rounded-full flex items-center justify-center shrink-0 border shadow-2xs",
                        isPublic
                          ? "bg-[#FFE4D0] text-[#E06A26] border-[#F5C6A3]"
                          : "bg-[#EFEAE2] text-[#736B63] border-[#DFD5C5]"
                      )}
                    >
                      {isPublic ? (
                        <Globe className="h-4 w-4" />
                      ) : (
                        <Lock className="h-4 w-4" />
                      )}
                    </div>

                    <div className="min-w-0">
                      {isOwner ? (
                        <select
                          value={share.accessMode}
                          onChange={(e) => {
                            const nextMode = e.target.value as "public" | "specific_people";
                            patchShare(
                              {
                                accessMode: nextMode,
                                ...(nextMode === "specific_people"
                                  ? { allowPublicEditing: false }
                                  : {}),
                              },
                              nextMode === "public"
                                ? "Link is now open to anyone with the URL"
                                : "Restricted link to people added above",
                              (prev) => ({
                                ...prev,
                                share: prev.share
                                  ? {
                                      ...prev.share,
                                      accessMode: nextMode,
                                      allowPublicEditing:
                                        nextMode === "specific_people"
                                          ? false
                                          : prev.share.allowPublicEditing,
                                    }
                                  : prev.share,
                              })
                            );
                          }}
                          aria-label="Collaboration link access level"
                          className="text-xs font-bold text-[#24211F] bg-transparent focus:outline-none cursor-pointer -ml-1 pr-2 py-0.5 rounded-lg hover:bg-white/70"
                        >
                          <option value="specific_people">Only people added</option>
                          <option value="public">Anyone with the link</option>
                        </select>
                      ) : (
                        <div className="text-xs font-bold text-[#24211F]">
                          {isPublic ? "Anyone with the link" : "Only people added"}
                        </div>
                      )}

                      <p className="text-[11px] text-[#817A72] leading-snug mt-0.5">
                        {!isPublic
                          ? "Only people added above can sign in and open this link."
                          : allowPublicEdit
                          ? "Anyone who signs in with this link can edit."
                          : editorCount > 0
                          ? "Public visitors can view. Added editors can sign in on this link to edit."
                          : "Anyone with the link can view (read-only)."}
                      </p>
                    </div>
                  </div>

                  {/* Canva-style Can view / Can edit dropdown when Anyone with the link is chosen */}
                  {isPublic && (
                    <div className="shrink-0">
                      {isOwner ? (
                        <select
                          value={allowPublicEdit ? "editor" : "viewer"}
                          onChange={(e) => {
                            const nextPublicEdit = e.target.value === "editor";
                            patchShare(
                              { allowPublicEditing: nextPublicEdit },
                              nextPublicEdit
                                ? "Anyone with the link can now sign in to edit"
                                : "Public visitors set to Can view (specified editors keep edit access)",
                              (prev) => ({
                                ...prev,
                                share: prev.share
                                  ? { ...prev.share, allowPublicEditing: nextPublicEdit }
                                  : prev.share,
                              })
                            );
                          }}
                          aria-label="Public link permission"
                          className={cn(
                            "h-8 rounded-xl border px-2.5 text-xs font-bold focus:outline-none cursor-pointer shadow-2xs",
                            allowPublicEdit
                              ? "bg-[#FFE4D0] border-[#F5C6A3] text-[#C4581B]"
                              : "bg-white border-[#EDE5D9] text-[#24211F]"
                          )}
                        >
                          <option value="viewer">Can view</option>
                          <option value="editor">Can edit</option>
                        </select>
                      ) : (
                        <span className="text-xs font-bold text-[#736B63] px-2.5 py-1 rounded-xl bg-white border border-[#EDE5D9]">
                          {allowPublicEdit ? "Can edit" : "Can view"}
                        </span>
                      )}
                    </div>
                  )}
                </div>

                {/* ALWAYS-VISIBLE SHARE URL & COPY BAR */}
                {share.url ? (
                  <div className="space-y-2">
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        readOnly
                        value={share.url}
                        onClick={(e) => (e.target as HTMLInputElement).select()}
                        aria-label="Share link URL"
                        className="clay-inset flex-1 h-10 px-3.5 rounded-full text-xs font-mono text-[#524B43] bg-[#FAF7F0] select-all focus:outline-none truncate"
                      />

                      <button
                        type="button"
                        onClick={handleCopyLink}
                        className={cn(
                          "h-10 px-5 rounded-full text-xs font-bold shrink-0 flex items-center gap-1.5 transition-all cursor-pointer active:scale-95",
                          copied
                            ? "bg-emerald-600 text-white shadow-[0_4px_12px_rgba(16,185,129,0.3)]"
                            : "clay-btn-primary"
                        )}
                      >
                        {copied ? (
                          <>
                            <Check className="h-3.5 w-3.5 stroke-[2.5]" />
                            <span>Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5 stroke-[2.2]" />
                            <span>Copy link</span>
                          </>
                        )}
                      </button>
                    </div>

                    {/* Subtle Footer Utility Actions */}
                    <div className="flex items-center justify-between px-1 pt-0.5 text-[11px] text-[#817A72]">
                      <div className="flex items-center gap-3">
                        <a
                          href={share.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 font-semibold text-[#736B63] hover:text-[#F58B35] transition-colors"
                        >
                          <ExternalLink className="h-3 w-3" />
                          <span>Preview link</span>
                        </a>

                        {share.viewCount > 0 && (
                          <span className="inline-flex items-center gap-1 text-[#9C9286]">
                            <Eye className="h-3 w-3" />
                            <span>{share.viewCount} views</span>
                          </span>
                        )}
                      </div>

                      {isOwner && (
                        <button
                          type="button"
                          onClick={handleResetLink}
                          disabled={resetting || saving}
                          className="inline-flex items-center gap-1 font-semibold text-[#817A72] hover:text-[#EE624E] transition-colors cursor-pointer disabled:opacity-50"
                          title="Invalidate current URL and create a fresh link"
                        >
                          <RefreshCw
                            className={cn("h-3 w-3", resetting && "animate-spin")}
                          />
                          <span>Reset link</span>
                        </button>
                      )}
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-[#817A72] italic px-1">
                    Only workspace owners and editors can copy this restricted link.
                  </p>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
