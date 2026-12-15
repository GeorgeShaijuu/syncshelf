"use client";

import * as React from "react";
import {
  X,
  Copy,
  Check,
  Lock,
  Globe,
  RefreshCw,
  Loader2,
  AlertTriangle,
  ChevronDown,
  Send,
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
      if (
        payload.updateMemberRole ||
        payload.removeCollaboratorUid ||
        payload.addRecipient ||
        payload.updateRecipient
      ) {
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

  const handleSendInvite = async (e: React.FormEvent) => {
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
      `Sent access to ${cleanEmail} (${chosenPerm === "editor" ? "Can edit" : "Can view"})`,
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
        "Reset this share link? The previous link will stop working immediately, and a new link will be generated while keeping your people list."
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
      showNotice("New link generated. Previous link deactivated.");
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
  const isPublic = share?.accessMode === "public";
  const allowPublicEdit = Boolean(share?.allowPublicEditing);

  return (
    <div
      className="fixed inset-0 z-[60] bg-[#24211F]/10"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`Share ${workspace.name}`}
    >
      {/* Top-right Canva-style popover anchored cleanly below the top-right Share button */}
      <div
        className="fixed top-[3.75rem] md:top-[4.5rem] right-3 sm:right-6 w-[calc(100vw-1.5rem)] sm:w-[440px] max-h-[calc(100dvh-9.25rem)] md:max-h-[calc(100dvh-5.5rem)] flex flex-col rounded-3xl border border-[#EDE5D9] bg-[#FFFEFA] shadow-[0_24px_60px_rgba(36,33,31,0.18),0_6px_20px_rgba(36,33,31,0.08),inset_0_1px_1px_rgba(255,255,255,1)] overflow-hidden animate-in fade-in slide-in-from-top-2 duration-150 select-none"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#EDE5D9]/80 shrink-0">
          <h2 className="text-[15px] font-extrabold text-[#24211F] tracking-tight truncate pr-3">
            Share &ldquo;{workspace.name}&rdquo;
          </h2>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close Share dialog"
            className="h-8 w-8 rounded-full flex items-center justify-center text-[#817A72] hover:text-[#24211F] hover:bg-[#F5EFE5] transition-colors cursor-pointer shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        {loading ? (
          <div className="py-16 px-6 flex flex-col items-center justify-center gap-3 text-xs text-[#817A72]">
            <Loader2 className="h-6 w-6 animate-spin text-[#F58B35]" />
            <span>Loading share settings...</span>
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6 scrollbar-thin">
            {/* Alerts */}
            {error && (
              <div className="rounded-2xl border border-[#EE624E]/25 bg-[#EE624E]/10 px-4 py-3 text-xs text-[#D94F3C] flex items-center gap-2.5 font-medium">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {statusNotice && !error && (
              <div className="rounded-2xl border border-emerald-500/25 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-700 flex items-center gap-2.5 font-medium animate-in fade-in duration-150">
                <Check className="h-3.5 w-3.5 shrink-0" />
                <span>{statusNotice}</span>
              </div>
            )}

            {/* 1. Invite People + Role + Send */}
            {isOwner && (
              <form onSubmit={handleSendInvite} className="space-y-3">
                <div className="flex items-center gap-2.5">
                  <input
                    type="email"
                    placeholder="Add people by email..."
                    value={inviteEmail}
                    onChange={(e) => setInviteEmail(e.target.value)}
                    disabled={addingPerson}
                    className="flex-1 min-w-0 h-11 px-4 rounded-xl border border-[#E6DDD0] bg-[#FAF7F0] text-xs font-medium text-[#24211F] placeholder:text-[#AAA197] focus:bg-white focus:border-[#F58B35]/70 focus:outline-none transition-all select-text"
                  />

                  <div className="relative shrink-0">
                    <select
                      value={invitePermission}
                      onChange={(e) =>
                        setInvitePermission(e.target.value as SharePermission)
                      }
                      aria-label="Permission role for invited person"
                      className="appearance-none h-11 pl-3.5 pr-8 rounded-xl bg-[#FAF7F0] border border-[#E6DDD0] text-xs font-semibold text-[#24211F] focus:bg-white focus:border-[#F58B35]/70 focus:outline-none cursor-pointer transition-colors"
                    >
                      <option value="editor">Can edit</option>
                      <option value="viewer">Can view</option>
                    </select>
                    <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#817A72]" />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={addingPerson || !inviteEmail.trim()}
                  className="clay-btn-primary w-full h-10 px-5 rounded-xl text-xs font-bold flex items-center justify-center gap-2 disabled:opacity-45 disabled:pointer-events-none cursor-pointer transition-all"
                >
                  {addingPerson ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <>
                      <Send className="h-3.5 w-3.5 stroke-[2.2]" />
                      <span>Send</span>
                    </>
                  )}
                </button>
              </form>
            )}

            {/* 2. People with access */}
            <div className="space-y-3">
              <div className="text-xs font-bold text-[#24211F] px-0.5">
                People with access
              </div>

              <div className="max-h-52 overflow-y-auto space-y-2 pr-0.5 scrollbar-thin">
                {people.map((person) => {
                  const initial = (person.displayName || person.email || "U")
                    .charAt(0)
                    .toUpperCase();
                  const isPersonOwner = person.role === "owner";

                  return (
                    <div
                      key={person.id}
                      className="flex items-center justify-between gap-3 px-4 py-3 rounded-2xl bg-[#FAF7F0]/80 border border-[#EDE5D9]/80 hover:bg-[#FAF7F0] transition-colors"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        {person.avatarUrl ? (
                          /* eslint-disable-next-line @next/next/no-img-element */
                          <img
                            src={person.avatarUrl}
                            alt={person.displayName}
                            className="h-9 w-9 rounded-full object-cover border border-[#EDE5D9] shrink-0"
                          />
                        ) : (
                          <div
                            className={cn(
                              "h-9 w-9 rounded-full flex items-center justify-center text-xs font-bold shrink-0 shadow-2xs",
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

                        <div className="min-w-0 space-y-0.5">
                          <div className="text-xs font-bold text-[#24211F] truncate">
                            {person.displayName}
                          </div>
                          {person.email && (
                            <p className="text-[11px] text-[#817A72] truncate">
                              {person.email}
                            </p>
                          )}
                        </div>
                      </div>

                      {/* Spacious Role Control */}
                      <div className="shrink-0">
                        {isPersonOwner ? (
                          <span className="inline-flex items-center h-9 px-3.5 rounded-xl bg-[#F5EFE5] text-xs font-bold text-[#736B63]">
                            Owner
                          </span>
                        ) : isOwner ? (
                          <div className="relative">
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
                                "appearance-none h-9 pl-3.5 pr-8 rounded-xl border text-xs font-bold focus:outline-none cursor-pointer transition-colors",
                                person.role === "editor"
                                  ? "bg-[#FFE4D0]/75 border-[#F5C6A3] text-[#C4581B]"
                                  : "bg-white border-[#E4DBCE] text-[#3D3731]"
                              )}
                            >
                              <option value="editor">Can edit</option>
                              <option value="viewer">Can view</option>
                              <option value="remove">Remove access</option>
                            </select>
                            <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#817A72]" />
                          </div>
                        ) : (
                          <span className="inline-flex items-center h-9 px-3.5 rounded-xl bg-white border border-[#EDE5D9] text-xs font-semibold text-[#736B63]">
                            {person.role === "editor" ? "Can edit" : "Can view"}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* 3. Collaboration link access control */}
            {share && (
              <div className="pt-4 border-t border-[#EDE5D9]/80 space-y-3">
                <div className="text-xs font-bold text-[#24211F] px-0.5">
                  Collaboration link
                </div>

                <div className="p-4 rounded-2xl bg-[#FAF7F0] border border-[#EDE5D9] space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0 flex-1">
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

                      <div className="min-w-0 flex-1">
                        {isOwner ? (
                          <div className="relative inline-block max-w-full">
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
                                    ? "Anyone with the link can now access"
                                    : "Restricted to people added above",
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
                              className="appearance-none h-9 pl-3 pr-8 rounded-xl bg-white border border-[#E4DBCE] text-xs font-bold text-[#24211F] focus:outline-none focus:border-[#F58B35]/70 cursor-pointer max-w-full"
                            >
                              <option value="specific_people">Only people added</option>
                              <option value="public">Anyone with the link</option>
                            </select>
                            <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#817A72]" />
                          </div>
                        ) : (
                          <div className="text-xs font-bold text-[#24211F]">
                            {isPublic ? "Anyone with the link" : "Only people added"}
                          </div>
                        )}
                      </div>
                    </div>

                    {isPublic && (
                      <div className="shrink-0">
                        {isOwner ? (
                          <div className="relative">
                            <select
                              value={allowPublicEdit ? "editor" : "viewer"}
                              onChange={(e) => {
                                const nextPublicEdit = e.target.value === "editor";
                                patchShare(
                                  { allowPublicEditing: nextPublicEdit },
                                  nextPublicEdit
                                    ? "Anyone with the link can sign in to edit"
                                    : "Public visitors set to Can view",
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
                                "appearance-none h-9 pl-3.5 pr-8 rounded-xl border text-xs font-bold focus:outline-none cursor-pointer shadow-2xs",
                                allowPublicEdit
                                  ? "bg-[#FFE4D0] border-[#F5C6A3] text-[#C4581B]"
                                  : "bg-white border-[#E4DBCE] text-[#24211F]"
                              )}
                            >
                              <option value="viewer">Can view</option>
                              <option value="editor">Can edit</option>
                            </select>
                            <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#817A72]" />
                          </div>
                        ) : (
                          <span className="inline-flex items-center h-9 px-3.5 rounded-xl bg-white border border-[#EDE5D9] text-xs font-bold text-[#736B63]">
                            {allowPublicEdit ? "Can edit" : "Can view"}
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  <p className="text-[11.5px] text-[#817A72] leading-relaxed pl-1">
                    {!isPublic
                      ? "Only people added above can open this link."
                      : allowPublicEdit
                      ? "Anyone with this link can view, or sign in to edit."
                      : "Anyone with this link can view (added editors can edit)."}
                  </p>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Footer Action Bar: Copy link button (no raw link shown) + optional Reset */}
        {!loading && share && (
          <div className="px-6 py-4 border-t border-[#EDE5D9]/80 bg-[#FAF7F0]/60 shrink-0">
            {share.url ? (
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={handleCopyLink}
                  className={cn(
                    "flex-1 h-11 px-5 rounded-xl text-xs font-bold flex items-center justify-center gap-2 transition-all cursor-pointer active:scale-[0.98]",
                    copied
                      ? "bg-emerald-600 text-white shadow-[0_4px_12px_rgba(16,185,129,0.28)]"
                      : "clay-btn-primary"
                  )}
                >
                  {copied ? (
                    <>
                      <Check className="h-4 w-4 stroke-[2.5]" />
                      <span>Copied link</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-4 w-4 stroke-[2.2]" />
                      <span>Copy link</span>
                    </>
                  )}
                </button>

                {isOwner && (
                  <button
                    type="button"
                    onClick={handleResetLink}
                    disabled={resetting || saving}
                    title="Reset link (invalidate old link and generate a new one)"
                    aria-label="Reset share link"
                    className="h-11 w-11 rounded-xl border border-[#E4DBCE] bg-white hover:bg-[#F5EFE5] text-[#736B63] hover:text-[#EE624E] flex items-center justify-center transition-colors cursor-pointer disabled:opacity-50 shrink-0"
                  >
                    <RefreshCw
                      className={cn("h-4 w-4", resetting && "animate-spin")}
                    />
                  </button>
                )}
              </div>
            ) : (
              <p className="text-xs text-[#817A72] italic text-center py-1">
                Only workspace owners and editors can copy this restricted link.
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
