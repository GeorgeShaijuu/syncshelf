"use client";

import * as React from "react";
import { BOARD_LANES, BoardLane } from "./board-lane";
import { BoardLaneSkeleton } from "@/components/ui/lottie-skeleton";
import dynamic from "next/dynamic";
import { FocusMinimisedPanel } from "./focus-minimised-panel";
import { SelectionToolbar } from "./selection-toolbar";
import { useBoard } from "./board-context";

const FocusExpandedLane = dynamic(
  () => import("./focus-expanded-lane").then((m) => m.FocusExpandedLane),
  { ssr: false }
);
const EditItemModal = dynamic(
  () => import("@/features/clipboard/edit-item-modal").then((m) => m.EditItemModal),
  { ssr: false }
);
const DeleteItemDialog = dynamic(
  () => import("@/features/clipboard/delete-item-dialog").then((m) => m.DeleteItemDialog),
  { ssr: false }
);
const CanvaShareModal = dynamic(
  () => import("@/features/shares/canva-share-modal").then((m) => m.CanvaShareModal),
  { ssr: false }
);
const QuickCaptureModal = dynamic(
  () => import("@/features/clipboard/quick-capture-modal").then((m) => m.QuickCaptureModal),
  { ssr: false }
);
import { Workspace } from "@/features/workspaces/workspace-context";
import { ClipboardItem, ClipboardItemType } from "@/lib/validation/item";
import { getAuthHeaders } from "@/features/auth/auth-helpers";
import { cn } from "@/lib/utils";

interface BoardCanvasProps {
  workspace: Workspace;
  items: ClipboardItem[];
  loading: boolean;
  canManage: boolean;
  onPinToggle: (item: ClipboardItem) => void;
  onItemCreated: (item: ClipboardItem) => void;
  onItemReconciled?: (tempId: string, realItem: ClipboardItem) => void;
  onItemUpdated: (item: ClipboardItem) => void;
  onItemDeleted: (id: string) => void;
  customUpdateUrl?: (item: ClipboardItem) => string;
  customDeleteUrl?: (item: ClipboardItem) => string;
  customCreateUrl?: string;
  customBatchUrl?: string;
  hasLeftRail?: boolean;
}

export function BoardCanvas({
  workspace,
  items,
  loading,
  canManage,
  onPinToggle,
  onItemCreated,
  onItemReconciled,
  onItemUpdated,
  onItemDeleted,
  customUpdateUrl,
  customDeleteUrl,
  customCreateUrl,
  customBatchUrl,
  hasLeftRail = true,
}: BoardCanvasProps) {
  const {
    searchQuery,
    activeTool,
    toggleSelectTool,
    isBookmarkOnly,
    selectedItemIds,
    toggleSelectItem,
    selectAllItems,
    clearSelection,
    quickCaptureOpen,
    setQuickCaptureOpen,
  } = useBoard();

  const boardRef = React.useRef<HTMLDivElement | null>(null);
  const [isMouseDown, setIsMouseDown] = React.useState(false);
  const [dragStartX, setDragStartX] = React.useState(0);
  const [dragScrollLeft, setDragScrollLeft] = React.useState(0);

  // Bottom scrollbar indicator state (0 to 1)
  const [scrollRatio, setScrollRatio] = React.useState(0);

  // Active selected lane block (when selected, mouse wheel scrolls that lane vertically)
  const [activeLaneId, setActiveLaneId] = React.useState<ClipboardItemType | null>(null);

  // Focus Mode / Maximise Lane state
  const [maximisedLaneId, setMaximisedLaneId] = React.useState<ClipboardItemType | null>(null);

  // Enabled lanes controlled by Workspace Admin settings
  const visibleLanes = React.useMemo(() => {
    const disabledSet = new Set(workspace.settings?.disabledTypes || []);
    return BOARD_LANES.filter((l) => !disabledSet.has(l.id));
  }, [workspace.settings?.disabledTypes]);

  // Keyboard shortcut: Escape restores normal board mode
  React.useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && maximisedLaneId) {
        setMaximisedLaneId(null);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [maximisedLaneId]);

  // Exit Focus Mode if the focused shelf is turned off in Settings
  React.useEffect(() => {
    if (maximisedLaneId && !visibleLanes.some((l) => l.id === maximisedLaneId)) {
      setMaximisedLaneId(null);
    }
  }, [maximisedLaneId, visibleLanes]);

  const maximisedLane = React.useMemo(() => {
    if (!maximisedLaneId) return null;
    return visibleLanes.find((l) => l.id === maximisedLaneId) || null;
  }, [maximisedLaneId, visibleLanes]);

  // Modals state
  const [editingItem, setEditingItem] = React.useState<ClipboardItem | null>(null);
  const [deletingItem, setDeletingItem] = React.useState<ClipboardItem | null>(null);
  const [shareModalOpen, setShareModalOpen] = React.useState(false);
  const [shareItemIds, setShareItemIds] = React.useState<string[]>([]);
  const [batchActionLoading, setBatchActionLoading] = React.useState(false);
  const [syncErrorNotice, setSyncErrorNotice] = React.useState<string | null>(null);

  const reportSyncError = React.useCallback((msg: string) => {
    setSyncErrorNotice(msg);
    setTimeout(() => {
      setSyncErrorNotice((prev) => (prev === msg ? null : prev));
    }, 4500);
  }, []);

  // Listen to board scroll to update bottom slider
  const handleScroll = () => {
    if (!boardRef.current) return;
    const { scrollLeft, scrollWidth, clientWidth } = boardRef.current;
    const maxScroll = scrollWidth - clientWidth;
    if (maxScroll > 0) {
      setScrollRatio(Math.min(Math.max(scrollLeft / maxScroll, 0), 1));
    }
  };

  // Slider track reference and drag state
  const sliderTrackRef = React.useRef<HTMLDivElement | null>(null);
  const [isSliderDragging, setIsSliderDragging] = React.useState(false);

  // Drag-to-scroll across board on mouse move
  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    // Ignore right clicks or clicks on interactive inputs/buttons/links/menus
    if (e.button === 2) return;
    const target = e.target as HTMLElement | null;
    const isInteractive = target?.closest(
      "button, a, input, textarea, select, [role='menu'], [role='menuitem']"
    );
    if (isInteractive) return;

    const isCanvasBg = target?.classList.contains("board-canvas-bg");
    const isLaneHeaderOrTray = target?.closest(".board-lane-container");
    const isInsideCardScroll = target?.closest(".lane-cards-scroll");

    // Initiate drag if Hand tool is active, middle button, or clicking canvas background / lane headers
    if (
      activeTool === "hand" ||
      e.button === 1 ||
      isCanvasBg ||
      (isLaneHeaderOrTray && !isInsideCardScroll)
    ) {
      if (!boardRef.current) return;
      setIsMouseDown(true);
      setDragStartX(e.pageX - boardRef.current.offsetLeft);
      setDragScrollLeft(boardRef.current.scrollLeft);
    }
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!isMouseDown || !boardRef.current) return;
    e.preventDefault();
    const x = e.pageX - boardRef.current.offsetLeft;
    const walk = (x - dragStartX) * 1.5;
    boardRef.current.scrollLeft = dragScrollLeft - walk;
  };

  const handleMouseUpOrLeave = () => {
    setIsMouseDown(false);
  };

  // Horizontal mouse wheel navigation across the entire board
  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (!boardRef.current) return;
    const absX = Math.abs(e.deltaX);
    const absY = Math.abs(e.deltaY);
    const target = e.target as HTMLElement | null;
    const isOverLane = Boolean(target?.closest(".board-lane-container"));

    // Vertical scroll while hovering over any shelf must only scroll that shelf vertically
    if (isOverLane && absY >= absX && !e.shiftKey) {
      return;
    }

    // Horizontal scroll anywhere (or vertical scroll over empty canvas background) pans shelves horizontally
    const delta = absX > absY ? e.deltaX : e.deltaY;
    if (delta !== 0) {
      boardRef.current.scrollLeft += delta * 1.35;
    }
  };

  // Update board position from bottom slider position
  const updateScrollFromSlider = React.useCallback((clientX: number) => {
    if (!sliderTrackRef.current || !boardRef.current) return;
    const rect = sliderTrackRef.current.getBoundingClientRect();
    const clickRatio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const maxScroll = boardRef.current.scrollWidth - boardRef.current.clientWidth;
    boardRef.current.scrollLeft = clickRatio * maxScroll;
  }, []);

  const handleSliderMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsSliderDragging(true);
    updateScrollFromSlider(e.clientX);
  };

  React.useEffect(() => {
    if (!isSliderDragging) return;
    const handleWindowMouseMove = (e: MouseEvent) => {
      updateScrollFromSlider(e.clientX);
    };
    const handleWindowMouseUp = () => {
      setIsSliderDragging(false);
    };
    window.addEventListener("mousemove", handleWindowMouseMove);
    window.addEventListener("mouseup", handleWindowMouseUp);
    return () => {
      window.removeEventListener("mousemove", handleWindowMouseMove);
      window.removeEventListener("mouseup", handleWindowMouseUp);
    };
  }, [isSliderDragging, updateScrollFromSlider]);

  // Filter items based on active search and bookmark filter
  const filteredItems = React.useMemo(() => {
    return items.filter((item) => {
      if (!item) return false;

      // Bookmark / Pin filter
      if (isBookmarkOnly && !item.isPinned) {
        return false;
      }

      // Search query filter
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const matchesTitle = item.title?.toLowerCase().includes(q);
        const matchesContent = item.content?.toLowerCase().includes(q);
        const matchesFile = item.originalFileName?.toLowerCase().includes(q);
        const matchesLang = item.language?.toLowerCase().includes(q);
        const matchesTags = (item.tags || []).some((t) => t.toLowerCase().includes(q));

        if (!matchesTitle && !matchesContent && !matchesFile && !matchesLang && !matchesTags) {
          return false;
        }
      }

      return true;
    });
  }, [items, isBookmarkOnly, searchQuery]);

  // Group items by content type lane
  const laneItemMap = React.useMemo(() => {
    const map = new Map<ClipboardItemType, ClipboardItem[]>();
    for (const lane of BOARD_LANES) {
      map.set(lane.id, []);
    }

    for (const item of filteredItems) {
      const type = item.type || "text";
      const list = map.get(type);
      if (list) {
        list.push(item);
      } else {
        map.get("file")?.push(item);
      }
    }

    // Sort items inside each lane: pinned first, then newest first
    for (const [, list] of map) {
      list.sort((a, b) => {
        if (a.isPinned !== b.isPinned) {
          return a.isPinned ? -1 : 1;
        }
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      });
    }

    return map;
  }, [filteredItems]);

  // Selection toolbar actions
  const handleSelectAll = () => {
    const allIds = filteredItems.map((i) => i.id).filter(Boolean);
    selectAllItems(allIds);
  };

  const handleCardShare = (item: ClipboardItem) => {
    setShareItemIds([item.id]);
    setShareModalOpen(true);
  };

  const handleBatchShare = () => {
    setShareItemIds(Array.from(selectedItemIds));
    setShareModalOpen(true);
  };

  const handleAddItemToLane = (laneId?: string) => {
    setQuickCaptureOpen(true);
  };

  const handlePasteToLane = async (laneId: string) => {
    if (!canManage) return;
    try {
      const text = await navigator.clipboard.readText();
      if (!text.trim()) {
        setQuickCaptureOpen(true);
        return;
      }

      const trimmed = text.trim();
      const tempId = `temp_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const nowIso = new Date().toISOString();
      const optimisticItem: ClipboardItem = {
        id: tempId,
        workspaceId: workspace.id,
        type: laneId as ClipboardItemType,
        title: text.slice(0, 60).trim(),
        content: trimmed,
        createdBy: "me",
        createdAt: nowIso,
        updatedAt: nowIso,
        isPinned: false,
        tags: [],
        contentLength: trimmed.length,
      };
      onItemCreated(optimisticItem);

      const headers = await getAuthHeaders();
      const createEndpoint = customCreateUrl || `/api/workspaces/${workspace.id}/items`;
      const res = await fetch(createEndpoint, {
        method: "POST",
        headers: {
          ...headers,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          type: laneId,
          title: text.slice(0, 60).trim(),
          content: trimmed,
          isPinned: false,
          tags: [],
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        const saved = data.item || data;
        if (onItemReconciled) {
          onItemReconciled(tempId, saved);
        } else {
          onItemDeleted(tempId);
          onItemCreated(saved);
        }
      } else {
        onItemDeleted(tempId);
        reportSyncError(data.error || "Failed to save pasted item.");
      }
    } catch {
      // Clipboard read permission denied or unavailable: open QuickCaptureModal cleanly
      setQuickCaptureOpen(true);
    }
  };

  const handleSelectLaneItems = (itemIds: string[]) => {
    if (activeTool !== "select") {
      toggleSelectTool();
    }
    selectAllItems(itemIds);
  };

  const batchEndpoint = customBatchUrl || `/api/workspaces/${workspace.id}/items/batch`;

  const handleBatchPinLane = async (laneItems: ClipboardItem[]) => {
    if (!canManage || laneItems.length === 0) return;
    const shouldPin = laneItems.some((i) => !i.isPinned);
    const itemsToUpdate = laneItems.filter((item) => item.isPinned !== shouldPin);
    if (itemsToUpdate.length === 0) return;

    // Optimistic update immediately
    itemsToUpdate.forEach((item) => onItemUpdated({ ...item, isPinned: shouldPin }));

    try {
      const headers = await getAuthHeaders();
      const res = await fetch(batchEndpoint, {
        method: "POST",
        headers: {
          ...headers,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          action: shouldPin ? "pin" : "unpin",
          itemIds: itemsToUpdate.map((i) => i.id),
        }),
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || "Failed to update pins.");
      }
    } catch (err: any) {
      console.error("Batch pin lane failed, rolling back:", err);
      itemsToUpdate.forEach((item) => onItemUpdated(item));
      reportSyncError(err?.message || "Failed to update pin status.");
    }
  };

  const handleBatchPin = async () => {
    if (!canManage || selectedItemIds.size === 0) return;

    const targetIds = Array.from(selectedItemIds);
    const selectedItems = items.filter((i) => selectedItemIds.has(i.id));
    const shouldPin = selectedItems.some((i) => !i.isPinned);

    // Instant optimistic update + clear selection
    selectedItems.forEach((item) => onItemUpdated({ ...item, isPinned: shouldPin }));
    clearSelection();

    try {
      const headers = await getAuthHeaders();
      const res = await fetch(batchEndpoint, {
        method: "POST",
        headers: {
          ...headers,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          action: shouldPin ? "pin" : "unpin",
          itemIds: targetIds,
        }),
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || "Failed to update selected items.");
      }
    } catch (err: any) {
      console.error("Batch pin failed, rolling back:", err);
      selectedItems.forEach((item) => onItemUpdated(item));
      reportSyncError(err?.message || "Failed to update selected items.");
    }
  };

  const handleBatchDelete = async () => {
    if (!canManage || selectedItemIds.size === 0) return;
    if (!window.confirm(`Delete ${selectedItemIds.size} selected items permanently?`)) {
      return;
    }

    const targetIds = Array.from(selectedItemIds);
    const deletedSnapshots = items.filter((i) => selectedItemIds.has(i.id));

    // Instant optimistic delete + clear selection
    targetIds.forEach((id) => onItemDeleted(id));
    clearSelection();

    try {
      const headers = await getAuthHeaders();
      const res = await fetch(batchEndpoint, {
        method: "POST",
        headers: {
          ...headers,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          action: "delete",
          itemIds: targetIds,
        }),
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || "Failed to delete selected items.");
      }
    } catch (err: any) {
      console.error("Batch delete failed, rolling back:", err);
      deletedSnapshots.forEach((item) => onItemCreated(item));
      reportSyncError(err?.message || "Failed to delete selected items.");
    }
  };

  const isSelectMode = activeTool === "select";

  return (
    <div className="relative flex-1 min-h-0 h-full w-full overflow-hidden select-none flex flex-col justify-between">
      {/* Either Focus Mode (Expanded Lane + Minimised Panel) OR Normal Multi-Lane Board */}
      {maximisedLaneId && maximisedLane ? (
        <div
          className={cn(
            "flex-1 min-h-0 w-full h-full px-3 pt-1.5 flex flex-col lg:flex-row items-stretch gap-2.5 lg:gap-4 overflow-hidden animate-in fade-in-50 duration-200",
            hasLeftRail
              ? "pb-20 md:pb-3 md:pl-20 md:pr-6"
              : "pb-3 md:px-6"
          )}
        >
          {/* Main Expanded Workspace */}
          <div className="order-2 lg:order-1 flex-1 min-h-0 min-w-0 flex flex-col">
            <FocusExpandedLane
              lane={maximisedLane}
              items={laneItemMap.get(maximisedLane.id) || []}
              canManage={canManage}
              onRestoreBoard={() => setMaximisedLaneId(null)}
              onAddItem={() => handleAddItemToLane(maximisedLane.id)}
              onPasteToLane={handlePasteToLane}
              onPinToggle={onPinToggle}
              onEdit={setEditingItem}
              onDelete={setDeletingItem}
              onShare={handleCardShare}
            />
          </div>

          {/* Right-Side Minimised Lanes Panel (Top compact switcher on < lg, right sidebar on lg+) */}
          <div className="order-1 lg:order-2 shrink-0 lg:h-full">
            <FocusMinimisedPanel
              currentLaneId={maximisedLaneId}
              laneItemMap={laneItemMap}
              lanes={visibleLanes}
              onSelectLane={setMaximisedLaneId}
            />
          </div>
        </div>
      ) : (
        <>
          {/* Horizontally navigable Board Canvas - Stretched out with luxurious depth */}
          <div
            ref={boardRef}
            onScroll={handleScroll}
            onMouseDown={handleMouseDown}
            onMouseMove={handleMouseMove}
            onMouseUp={handleMouseUpOrLeave}
            onMouseLeave={handleMouseUpOrLeave}
            onWheel={handleWheel}
            onClick={() => setActiveLaneId(null)}
            className={cn(
              "board-canvas-bg flex-1 min-h-0 w-full overflow-x-auto overflow-y-hidden px-3 pt-[86px] sm:pt-[86px] pb-2 sm:pb-3 flex items-start gap-4 sm:gap-5 md:gap-6 no-scrollbar snap-x snap-proximity md:snap-none",
              hasLeftRail ? "md:pl-20 md:pr-12" : "md:px-6",
              activeTool === "hand"
                ? isMouseDown
                  ? "cursor-grabbing"
                  : "cursor-grab"
                : isMouseDown
                ? "cursor-grabbing"
                : "cursor-default"
            )}
          >
            {loading ? (
              visibleLanes.map((lane) => <BoardLaneSkeleton key={lane.id} />)
            ) : visibleLanes.length === 0 ? (
              <div className="mx-auto my-auto max-w-md rounded-3xl border border-[#EDE5D9] bg-[#FFFEFA] p-6 text-center shadow-[0_12px_32px_rgba(36,33,31,0.06)]">
                <p className="text-sm font-bold text-[#24211F]">
                  All shelves are currently hidden
                </p>
                <p className="mt-1.5 text-xs text-[#6E675F] leading-relaxed">
                  Re-enable at least one shelf type inside Workspace Settings to view items on this board.
                </p>
              </div>
            ) : (
              visibleLanes.map((lane) => {
                const laneItems = laneItemMap.get(lane.id) || [];
                return (
                  <BoardLane
                    key={lane.id}
                    lane={lane}
                    items={laneItems}
                    canManage={canManage}
                    isSelectMode={isSelectMode}
                    selectedItemIds={selectedItemIds}
                    isActiveLane={activeLaneId === lane.id}
                    onSelectLane={setActiveLaneId}
                    onToggleSelectItem={toggleSelectItem}
                    onPinToggle={onPinToggle}
                    onEdit={setEditingItem}
                    onDelete={setDeletingItem}
                    onShare={handleCardShare}
                    onAddItem={handleAddItemToLane}
                    onSelectLaneItems={handleSelectLaneItems}
                    onBatchPin={handleBatchPinLane}
                    onMaximiseLane={setMaximisedLaneId}
                  />
                );
              })
            )}
          </div>

          {/* Horizontal Scrollbar Slider at Bottom Center */}
          <div
            className={cn(
              "h-6 w-full flex items-center justify-center pb-1.5 pointer-events-auto shrink-0",
              hasLeftRail ? "mb-[74px] md:mb-0" : "mb-1"
            )}
          >
            <div
              ref={sliderTrackRef}
              onMouseDown={handleSliderMouseDown}
              className="relative h-2 w-48 sm:w-72 md:w-80 rounded-full bg-[#E6E1D8] cursor-pointer overflow-hidden shadow-inner group"
            >
              <div
                className={cn(
                  "absolute top-0 bottom-0 h-full w-24 rounded-full bg-[#C5BFB5] hover:bg-[#A8A298] transition-all duration-75 shadow-xs cursor-grab",
                  isSliderDragging && "bg-[#9A9388] cursor-grabbing"
                )}
                style={{
                  left: `calc(${scrollRatio * 100}% - ${scrollRatio * 6}rem)`,
                }}
              />
            </div>
          </div>
        </>
      )}

      {/* Floating Selection Toolbar */}
      {isSelectMode && selectedItemIds.size > 0 && (
        <SelectionToolbar
          selectedCount={selectedItemIds.size}
          totalCount={filteredItems.length}
          onSelectAll={handleSelectAll}
          onClearSelection={clearSelection}
          onBatchPin={canManage ? handleBatchPin : undefined}
          onBatchShare={handleBatchShare}
          onBatchDelete={canManage ? handleBatchDelete : undefined}
          loading={batchActionLoading}
        />
      )}

      {/* Sync Error Toast */}
      {syncErrorNotice && (
        <div className="fixed bottom-6 right-6 z-50 rounded-2xl border border-[#EE624E]/30 bg-[#FFFEFA] px-4 py-2.5 text-xs font-semibold text-[#D94F3C] shadow-lg animate-in fade-in slide-in-from-bottom-3">
          {syncErrorNotice}
        </div>
      )}

      {/* Interactive Modals */}
      <QuickCaptureModal
        isOpen={quickCaptureOpen}
        workspaceId={workspace.id}
        maxUploadSizeMb={workspace.settings?.maxUploadSizeMb}
        disabledTypes={workspace.settings?.disabledTypes}
        onClose={() => setQuickCaptureOpen(false)}
        onItemCreated={onItemCreated}
        onItemReconciled={(tempId, realItem) => {
          if (onItemReconciled) {
            onItemReconciled(tempId, realItem);
          } else {
            onItemDeleted(tempId);
            onItemCreated(realItem);
          }
        }}
        onItemCreateError={(tempId, errMsg) => {
          onItemDeleted(tempId);
          reportSyncError(errMsg);
        }}
        customCreateUrl={customCreateUrl}
      />

      <EditItemModal
        item={editingItem}
        isOpen={Boolean(editingItem)}
        onClose={() => setEditingItem(null)}
        onItemUpdated={onItemUpdated}
        onUpdateError={(_prev, errMsg) => reportSyncError(errMsg)}
        customUpdateUrl={customUpdateUrl}
      />

      <DeleteItemDialog
        item={deletingItem}
        isOpen={Boolean(deletingItem)}
        onClose={() => setDeletingItem(null)}
        onItemDeleted={onItemDeleted}
        onDeleteError={(deletedSnapshot, errMsg) => {
          onItemCreated(deletedSnapshot);
          reportSyncError(errMsg);
        }}
        customDeleteUrl={customDeleteUrl}
      />

      {shareModalOpen && (
        <CanvaShareModal
          isOpen={shareModalOpen}
          workspace={workspace}
          onClose={() => {
            setShareModalOpen(false);
            setShareItemIds([]);
            clearSelection();
          }}
        />
      )}
    </div>
  );
}
