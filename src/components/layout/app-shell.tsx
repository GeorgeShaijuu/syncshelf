"use client";

import * as React from "react";
import { usePathname } from "next/navigation";
import { BoardTopNav } from "@/components/layout/board-top-nav";
import { FloatingToolbar } from "@/components/layout/floating-toolbar";
import { OrganicBackgroundArtwork } from "@/components/ui/organic-background-artwork";
import { BoardProvider, useBoard } from "@/features/clipboard/board/board-context";
import { useWorkspace } from "@/features/workspaces/workspace-context";
import { useWorkspaceItemsContext } from "@/features/clipboard/workspace-items-context";
import { QuickCaptureModal } from "@/features/clipboard/quick-capture-modal";
import { uploadFileToR2 } from "@/features/clipboard/r2-upload-client";
import { cn } from "@/lib/utils";

interface AppShellProps {
  children: React.ReactNode;
  onOpenQuickCapture?: () => void;
  syncState?: "live" | "syncing" | "offline" | "error";
  lastSyncedAt?: Date | null;
}

function AppShellInner({
  children,
  onOpenQuickCapture,
  syncState = "live",
  lastSyncedAt,
}: AppShellProps) {
  const pathname = usePathname();
  const { activeWorkspace } = useWorkspace();
  const {
    optimisticItemCreated,
    optimisticItemReconciled,
    optimisticItemDeleted,
  } = useWorkspaceItemsContext();
  const { quickCaptureOpen, setQuickCaptureOpen } = useBoard();
  const fileInputRef = React.useRef<HTMLInputElement | null>(null);
  const [uploadNotice, setUploadNotice] = React.useState<string | null>(null);

  const isFullScreenView = pathname === "/" || pathname === "/board" || pathname === "/calendar";
  const isBoardRoute = pathname === "/board";

  const handleTriggerUpload = () => {
    fileInputRef.current?.click();
  };

  const handleFileInputChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files || e.target.files.length === 0 || !activeWorkspace) return;
    const fileList = Array.from(e.target.files);

    for (const file of fileList) {
      try {
        const uploadedItem = await uploadFileToR2({
          workspaceId: activeWorkspace.id,
          file,
          title: file.name,
          maxUploadSizeMb: activeWorkspace.settings?.maxUploadSizeMb,
          disabledTypes: activeWorkspace.settings?.disabledTypes,
        });
        optimisticItemCreated(uploadedItem);
      } catch (err: any) {
        const msg = err?.message || "Failed to upload file.";
        console.error("Failed to upload file:", err);
        setUploadNotice(msg);
        setTimeout(() => {
          setUploadNotice((prev) => (prev === msg ? null : prev));
        }, 4500);
      }
    }

    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  return (
    <div className="relative flex flex-col h-[100dvh] w-full overflow-hidden bg-[#FAF7F0] text-[#24211F]">
      {/* Organic Corner Abstract Artwork */}
      <OrganicBackgroundArtwork />

      {/* Hidden File Input for Floating Toolbar Upload Action */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        className="hidden"
        onChange={handleFileInputChange}
      />

      {/* 1. Horizontal Top Navigation Bar */}
      <BoardTopNav syncState={syncState} lastSyncedAt={lastSyncedAt} />

      {/* 2. Floating Toolbar (Left rail on md+, Bottom dock on mobile) */}
      <FloatingToolbar
        onOpenCapture={onOpenQuickCapture}
        onTriggerUpload={handleTriggerUpload}
      />

      {/* 3. Main Workspace Area */}
      <main
        className={cn(
          "relative z-10 flex-1 min-h-0 w-full flex flex-col",
          isFullScreenView
            ? "overflow-hidden"
            : "overflow-y-auto overflow-x-hidden scrollbar-thin"
        )}
      >
        {isFullScreenView ? (
          children
        ) : (
          <div className="w-full min-h-full px-3 sm:px-5 pt-3 pb-24 md:pb-8 md:pl-20 md:pr-6 max-w-6xl mx-auto">
            {children}
          </div>
        )}
      </main>

      {/* Global QuickCaptureModal for non-/board routes (Calendar, Pinned, Spaces, etc.) */}
      {!isBoardRoute && activeWorkspace && (
        <QuickCaptureModal
          isOpen={quickCaptureOpen}
          workspaceId={activeWorkspace.id}
          maxUploadSizeMb={activeWorkspace.settings?.maxUploadSizeMb}
          disabledTypes={activeWorkspace.settings?.disabledTypes}
          onClose={() => setQuickCaptureOpen(false)}
          onItemCreated={optimisticItemCreated}
          onItemReconciled={optimisticItemReconciled}
          onItemCreateError={(tempId) => optimisticItemDeleted(tempId)}
        />
      )}

      {uploadNotice && (
        <div className="fixed bottom-20 md:bottom-6 right-4 md:right-6 z-50 rounded-2xl border border-[#EE624E]/30 bg-[#FFFEFA] px-4 py-2.5 text-xs font-semibold text-[#D94F3C] shadow-lg">
          {uploadNotice}
        </div>
      )}
    </div>
  );
}

export function AppShell(props: AppShellProps) {
  return (
    <BoardProvider>
      <AppShellInner {...props} />
    </BoardProvider>
  );
}
