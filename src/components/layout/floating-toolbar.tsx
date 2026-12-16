"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Plus,
  Upload,
  Layers,
  BookOpen,
  Settings,
  Calendar,
  LogOut,
} from "lucide-react";
import { useAuth } from "@/features/auth/auth-context";
import { useBoard } from "@/features/clipboard/board/board-context";
import { cn } from "@/lib/utils";

interface FloatingToolbarProps {
  onOpenCapture?: () => void;
  onTriggerUpload?: () => void;
}

export function FloatingToolbar({
  onOpenCapture,
  onTriggerUpload,
}: FloatingToolbarProps) {
  const { user, signOut } = useAuth();
  const { setQuickCaptureOpen } = useBoard();
  const pathname = usePathname();
  const [profileOpen, setProfileOpen] = React.useState(false);

  // Close profile dropdown on outside click or escape (uses data attributes so desktop & mobile rails never collide)
  React.useEffect(() => {
    if (!profileOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target?.closest("[data-profile-menu='true']") ||
        target?.closest("[data-profile-trigger='true']")
      ) {
        return;
      }
      setProfileOpen(false);
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setProfileOpen(false);
    };
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [profileOpen]);

  const handleSignOut = async () => {
    setProfileOpen(false);
    try {
      await signOut();
    } catch (err) {
      console.error("[SyncShelf Auth] Sign out warning:", err);
    }
    if (typeof window !== "undefined") {
      window.location.replace("/");
    }
  };

  const displayName = user?.displayName || user?.email?.split("@")[0] || "User";
  const userInitial = displayName.charAt(0).toUpperCase();

  const handleCapture = () => {
    if (onOpenCapture) {
      onOpenCapture();
    } else {
      setQuickCaptureOpen(true);
    }
  };

  const navItems = [
    {
      label: "Board",
      fullLabel: "Board Canvas",
      icon: Layers,
      href: "/board",
      isActive: pathname === "/board",
    },
    {
      label: "Calendar",
      fullLabel: "Calendar",
      icon: Calendar,
      href: "/calendar",
      isActive: pathname === "/calendar",
    },
    {
      label: "Docs",
      fullLabel: "Open Source & Docs",
      icon: BookOpen,
      href: "/open-source",
      isActive: pathname === "/open-source",
    },
    {
      label: "Settings",
      fullLabel: "Settings",
      icon: Settings,
      href: "/settings",
      isActive: pathname === "/settings",
    },
  ];

  const profileMenuContent = (
    <div
      data-profile-menu="true"
      className="fixed bottom-20 right-3 md:absolute md:left-14 md:bottom-0 md:right-auto z-50 w-56 rounded-2xl border border-[#E8E2D6] bg-[#FFFEFB] p-3 shadow-[0_12px_32px_rgba(20,15,10,0.14),0_4px_12px_rgba(20,15,10,0.08)] animate-pop-in"
    >
      <div className="flex items-center gap-2.5 pb-2.5 mb-2.5 border-b border-[#F0EBE1]">
        <div className="h-8 w-8 rounded-full bg-gradient-to-tr from-[#F28A32] via-[#E84B35] to-[#FFC84B] text-white flex items-center justify-center font-bold text-xs shrink-0 shadow-xs">
          {userInitial}
        </div>
        <div className="truncate text-xs">
          <div className="font-semibold text-[#151515] truncate">{displayName}</div>
          <div className="text-[10.5px] text-[#77736D] truncate">{user?.email}</div>
        </div>
      </div>

      <button
        type="button"
        onClick={handleSignOut}
        className="flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-xs text-[#E84B35] hover:bg-[#FFEBE8] transition-colors font-medium cursor-pointer active:scale-95"
      >
        <LogOut className="h-3.5 w-3.5" />
        <span>Sign Out</span>
      </button>
    </div>
  );

  return (
    <>
      {/* Desktop Left Floating Vertical Rail (md+) */}
      <aside className="hidden md:flex fixed left-4 top-24 z-30 flex-col items-center justify-between w-12 py-3 px-1.5 rounded-2xl bg-[#FFFEFA]/95 backdrop-blur-md border border-[#EDE5D9] shadow-[0_12px_32px_rgba(36,33,31,0.08),0_2px_8px_rgba(36,33,31,0.04),inset_0_1px_1px_rgba(255,255,255,0.95)] select-none">
        {/* Top action icons */}
        <div className="flex flex-col items-center gap-2.5 w-full">
          {/* 1. Add / Quick Capture (Tangerine/Peach Clay Rounded Square) */}
          <button
            type="button"
            onClick={handleCapture}
            title="Add / Paste anything (Ctrl+V)"
            aria-label="Add or Paste Item"
            className="group relative flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-b from-[#FFE4D0] to-[#FFDDC5] text-[#F58B35] border border-[#F5C6A3] shadow-[0_2px_8px_rgba(245,139,53,0.2),inset_0_1px_1px_rgba(255,255,255,0.9),inset_0_-1px_2px_rgba(230,160,110,0.25)] hover:scale-105 active:scale-90 transition-all cursor-pointer"
          >
            <Plus className="h-4 w-4 stroke-[2.2]" />
          </button>

          {/* 2. Upload Action */}
          <button
            type="button"
            onClick={onTriggerUpload}
            title="Upload files"
            aria-label="Upload files"
            className="group relative flex h-8 w-8 items-center justify-center rounded-xl text-[#817A72] hover:text-[#24211F] hover:bg-[#F5EFE5] active:scale-90 transition-all cursor-pointer"
          >
            <Upload className="h-4 w-4 stroke-[1.8]" />
          </button>

          {/* 3. Navigation Links */}
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                prefetch={true}
                title={item.fullLabel}
                aria-label={item.fullLabel}
                className={cn(
                  "group relative flex h-8 w-8 items-center justify-center rounded-xl transition-all cursor-pointer active:scale-90",
                  item.isActive
                    ? "bg-gradient-to-b from-[#FFE4D0] to-[#FFDDC5] text-[#F58B35] border border-[#F5C6A3] shadow-[0_2px_6px_rgba(245,139,53,0.18),inset_0_1px_1px_rgba(255,255,255,0.9)] font-semibold"
                    : "text-[#817A72] hover:text-[#24211F] hover:bg-[#F5EFE5]"
                )}
              >
                <Icon className="h-4 w-4 stroke-[1.8]" />
              </Link>
            );
          })}
        </div>

        {/* 4. Separator & User Profile Avatar at Bottom */}
        <div className="relative mt-2.5 pt-2.5 w-full flex flex-col items-center gap-2">
          <div className="w-5 h-[1px] bg-[#EDE5D9]" />

          <button
            data-profile-trigger="true"
            type="button"
            onClick={() => setProfileOpen((prev) => !prev)}
            title={`Signed in as ${displayName}`}
            aria-label="User Profile"
            className="h-7 w-7 rounded-full bg-gradient-to-tr from-[#F58B35] via-[#EE624E] to-[#FFD36C] text-white flex items-center justify-center font-bold text-[10px] shadow-[0_2px_6px_rgba(245,139,53,0.3),inset_0_1px_1px_rgba(255,255,255,0.6)] hover:ring-2 hover:ring-[#F58B35]/40 active:scale-90 transition-all cursor-pointer"
          >
            {userInitial}
          </button>

          {profileOpen && profileMenuContent}
        </div>
      </aside>

      {/* Mobile Bottom Dock (< md) with crisp labeled buttons so all actions are clearly seen */}
      <nav
        aria-label="Mobile Navigation"
        className="flex md:hidden fixed bottom-2.5 left-2.5 right-2.5 z-40 items-center justify-between gap-0.5 px-1.5 py-1.5 rounded-2xl bg-[#FFFEFA]/95 backdrop-blur-md border border-[#EDE5D9] shadow-[0_12px_32px_rgba(36,33,31,0.12),0_2px_8px_rgba(36,33,31,0.06),inset_0_1px_1px_rgba(255,255,255,0.95)] select-none"
      >
        <button
          type="button"
          onClick={handleCapture}
          aria-label="Add or Paste Item"
          className="flex-1 min-w-0 flex flex-col items-center justify-center gap-0.5 py-1 px-0.5 rounded-xl bg-gradient-to-b from-[#FFE4D0] to-[#FFDDC5] text-[#F58B35] border border-[#F5C6A3] shadow-2xs active:scale-95 transition-all cursor-pointer"
        >
          <Plus className="h-4 w-4 stroke-[2.2]" />
          <span className="text-[9.5px] font-bold leading-none truncate max-w-full">Add</span>
        </button>

        <button
          type="button"
          onClick={onTriggerUpload}
          aria-label="Upload files"
          className="flex-1 min-w-0 flex flex-col items-center justify-center gap-0.5 py-1 px-0.5 rounded-xl text-[#817A72] hover:text-[#24211F] hover:bg-[#F5EFE5] active:scale-95 transition-all cursor-pointer"
        >
          <Upload className="h-4 w-4 stroke-[1.9]" />
          <span className="text-[9.5px] font-semibold leading-none truncate max-w-full">Upload</span>
        </button>

        {navItems.map((item) => {
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              prefetch={true}
              aria-label={item.fullLabel}
              className={cn(
                "flex-1 min-w-0 flex flex-col items-center justify-center gap-0.5 py-1 px-0.5 rounded-xl transition-all cursor-pointer active:scale-95",
                item.isActive
                  ? "bg-gradient-to-b from-[#FFE4D0] to-[#FFDDC5] text-[#F58B35] border border-[#F5C6A3] font-bold"
                  : "text-[#817A72] hover:text-[#24211F] hover:bg-[#F5EFE5] font-semibold"
              )}
            >
              <Icon className="h-4 w-4 stroke-[1.9]" />
              <span className="text-[9.5px] leading-none truncate max-w-full">{item.label}</span>
            </Link>
          );
        })}

        <div className="relative flex-1 min-w-0">
          <button
            data-profile-trigger="true"
            type="button"
            onClick={() => setProfileOpen((prev) => !prev)}
            aria-label="User Profile"
            className="w-full flex flex-col items-center justify-center gap-0.5 py-1 px-0.5 rounded-xl text-[#817A72] hover:text-[#24211F] active:scale-95 transition-all cursor-pointer"
          >
            <span className="h-4 w-4 rounded-full bg-gradient-to-tr from-[#F58B35] via-[#EE624E] to-[#FFD36C] text-white flex items-center justify-center font-bold text-[9px]">
              {userInitial}
            </span>
            <span className="text-[9.5px] font-semibold leading-none truncate max-w-full">Account</span>
          </button>

          {profileOpen && profileMenuContent}
        </div>
      </nav>
    </>
  );
}
