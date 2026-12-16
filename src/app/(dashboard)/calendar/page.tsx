"use client";

import * as React from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useWorkspace } from "@/features/workspaces/workspace-context";
import { useWorkspaceItemsContext } from "@/features/clipboard/workspace-items-context";
import { ClayButton } from "@/components/ui/clay";
import { Calendar as CalendarIcon } from "lucide-react";
import {
  useGlobalPasteCapture,
  CapturedClipboardPayload,
  detectContent,
} from "@/features/clipboard/capture";
import { getAuthHeaders } from "@/features/auth/auth-helpers";
import { uploadFileToR2 } from "@/features/clipboard/r2-upload-client";
import { ClipboardItem, formatLocalDateString } from "@/lib/validation/item";

const CalendarView = dynamic(
  () => import("@/features/calendar/calendar-view").then((m) => m.CalendarView),
  { ssr: false }
);
const QuickCaptureModal = dynamic(
  () => import("@/features/clipboard/quick-capture-modal").then((m) => m.QuickCaptureModal),
  { ssr: false }
);

export default function CalendarPage() {
  const { activeWorkspace } = useWorkspace();
  const workspaceId = activeWorkspace?.id || "";
  const canManage =
    activeWorkspace?.role === "owner" || activeWorkspace?.role === "editor";

  // Realtime hook integrating onSnapshot and optimistic updates
  const {
    items,
    loading,
    optimisticPinToggle,
    optimisticItemCreated,
    optimisticItemReconciled,
    optimisticItemUpdated,
    optimisticItemDeleted,
  } = useWorkspaceItemsContext();

  // Track currently active calendar date in a ref for global keyboard paste
  const activeDateRef = React.useRef<string>(formatLocalDateString(new Date()));
  const [captureOpen, setCaptureOpen] = React.useState(false);
  const [captureDate, setCaptureDate] = React.useState<string | undefined>(undefined);

  const saveDetectedTextOptimistically = React.useCallback(
    async (
      detected: ReturnType<typeof detectContent>,
      targetDate: string
    ) => {
      if (!activeWorkspace) return;
      const tempId = `temp_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const nowIso = new Date().toISOString();
      optimisticItemCreated({
        id: tempId,
        workspaceId: activeWorkspace.id,
        type: detected.type,
        title: detected.title,
        content: detected.content,
        language: detected.language,
        calendarDate: targetDate,
        createdBy: "me",
        createdAt: nowIso,
        updatedAt: nowIso,
        isPinned: false,
        tags: [],
        contentLength: detected.content.length,
      });

      try {
        const headers = await getAuthHeaders();
        const res = await fetch(`/api/workspaces/${activeWorkspace.id}/items`, {
          method: "POST",
          headers: {
            ...headers,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            type: detected.type,
            title: detected.title,
            content: detected.content,
            language: detected.language,
            calendarDate: targetDate,
            isPinned: false,
            tags: [],
          }),
        });

        const data = await res.json().catch(() => ({}));
        if (res.ok) {
          const savedItem: ClipboardItem = data.item || data;
          optimisticItemReconciled(tempId, savedItem);
        } else {
          optimisticItemDeleted(tempId);
        }
      } catch (err) {
        console.error("Calendar paste save failed:", err);
        optimisticItemDeleted(tempId);
      }
    },
    [activeWorkspace, optimisticItemCreated, optimisticItemReconciled, optimisticItemDeleted]
  );

  // Universal Paste Handler: Ctrl+V / Cmd+V on Calendar saves to active date
  useGlobalPasteCapture({
    onCapture: async (payload: CapturedClipboardPayload) => {
      if (!activeWorkspace || !canManage || payload.kind === "empty") return;

      const targetDate = activeDateRef.current;

      if (payload.kind === "files") {
        for (const fileItem of payload.files) {
          try {
            const item = await uploadFileToR2({
              workspaceId: activeWorkspace.id,
              file: fileItem.file,
              title: fileItem.fileName,
              calendarDate: targetDate,
            });
            optimisticItemCreated(item);
          } catch (err) {
            console.error("Calendar paste upload failed:", err);
          }
        }
      } else if (payload.kind === "content") {
        await saveDetectedTextOptimistically(payload.content, targetDate);
      }
    },
    enabled: canManage,
  });

  // Handler for clicking the "Paste" button in the right panel
  const handlePasteButton = async (targetDateString: string) => {
    if (!activeWorkspace || !canManage) return;
    try {
      if (!navigator.clipboard?.readText) {
        setCaptureDate(targetDateString);
        setCaptureOpen(true);
        return;
      }
      const text = await navigator.clipboard.readText();
      if (!text || !text.trim()) {
        setCaptureDate(targetDateString);
        setCaptureOpen(true);
        return;
      }

      const detected = detectContent(text);
      await saveDetectedTextOptimistically(detected, targetDateString);
    } catch {
      // Browser denied programmatic clipboard.readText(): fall back cleanly to QuickCaptureModal
      setCaptureDate(targetDateString);
      setCaptureOpen(true);
    }
  };

  if (!activeWorkspace) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] p-8 text-center space-y-4">
        <div className="h-12 w-12 rounded-2xl bg-[#FFE8D6] text-[#A65E26] flex items-center justify-center mx-auto shadow-xs">
          <CalendarIcon className="h-6 w-6 stroke-[2]" />
        </div>
        <div className="space-y-1.5 max-w-sm">
          <h3 className="text-base font-bold text-[#24211F]">No Personal Calendar Active</h3>
          <p className="text-xs text-[#817A72]">
            Create a personal workspace to schedule and manage clips by date, or open a shared space.
          </p>
        </div>
        <Link href="/spaces">
          <ClayButton variant="primary" size="md">
            <span>Go to Spaces</span>
          </ClayButton>
        </Link>
      </div>
    );
  }

  return (
    <>
      <CalendarView
        workspace={activeWorkspace}
        items={items}
        loading={loading}
        canManage={canManage}
        onPinToggle={optimisticPinToggle}
        onItemCreated={optimisticItemCreated}
        onItemUpdated={optimisticItemUpdated}
        onItemDeleted={optimisticItemDeleted}
        onPasteCapture={(dateStr) => {
          activeDateRef.current = dateStr;
          handlePasteButton(dateStr);
        }}
      />
      <QuickCaptureModal
        isOpen={captureOpen}
        workspaceId={activeWorkspace.id}
        onClose={() => {
          setCaptureOpen(false);
          setCaptureDate(undefined);
        }}
        onItemCreated={optimisticItemCreated}
        onItemReconciled={optimisticItemReconciled}
        onItemCreateError={(tempId) => optimisticItemDeleted(tempId)}
        prefillCalendarDate={captureDate}
      />
    </>
  );
}
