"use client";

import * as React from "react";
import {
  Type,
  Code2,
  Link2,
  Image as ImageIcon,
  AudioLines,
  Video,
  FileText,
  Inbox,
  Check,
} from "lucide-react";
import {
  BoardTextCard,
  BoardCodeCard,
  BoardLinkCard,
  BoardImageCard,
  BoardAudioCard,
  BoardVideoCard,
  BoardFileCard,
} from "./board-card-renderers";
import { LaneActionMenu } from "./lane-action-menu";
import { SyncShelfCat, CatPalette } from "@/components/ui/syncshelf-cat";
import { ClipboardItem, ClipboardItemType } from "@/lib/validation/item";
import { cn } from "@/lib/utils";

export interface LaneDefinition {
  id: ClipboardItemType;
  title: string;
  badgeContent: React.ReactNode;
  badgeStyle: string;
  catPalette: CatPalette;
  catMoods: string[];
}

export const BOARD_LANES: LaneDefinition[] = [
  {
    id: "text",
    title: "Text",
    badgeContent: <Type className="h-3.5 w-3.5 stroke-[2.2]" />,
    badgeStyle: "bg-[#FFE8D6] text-[#A65E26]",
    catPalette: {
      body: "#F59E56",
      ear: "#E88235",
      earInner: "#FFE8D6",
      stripe: "#B65C1A",
      cheek: "#EE624E",
      tail: "#E88235",
    },
    catMoods: ["noted!", "purr~", "jot it down", "cozy ♥"],
  },
  {
    id: "code",
    title: "Codes",
    badgeContent: <Code2 className="h-3.5 w-3.5 stroke-[2.2]" />,
    badgeStyle: "bg-[#EEE4F5] text-[#8A56AC]",
    catPalette: {
      body: "#A774CC",
      ear: "#8A56AC",
      earInner: "#EEE4F5",
      stripe: "#5F347D",
      cheek: "#E06C9F",
      tail: "#8A56AC",
    },
    catMoods: ["0 bugs!", "python ok", "ship it ✦", "purr~"],
  },
  {
    id: "link",
    title: "Links",
    badgeContent: <Link2 className="h-3.5 w-3.5 stroke-[2.2]" />,
    badgeStyle: "bg-[#FFF3D6] text-[#D48B28]",
    catPalette: {
      body: "#E6A83A",
      ear: "#D48B28",
      earInner: "#FFF3D6",
      stripe: "#9C6414",
      cheek: "#EE624E",
      tail: "#D48B28",
    },
    catMoods: ["bookmarked!", "quick link", "purr~", "click ✦"],
  },
  {
    id: "image",
    title: "Images",
    badgeContent: <ImageIcon className="h-3.5 w-3.5 stroke-[2.2]" />,
    badgeStyle: "bg-[#FFE2D9] text-[#E84B35]",
    catPalette: {
      body: "#F06E5B",
      ear: "#E84B35",
      earInner: "#FFE2D9",
      stripe: "#AE2B1B",
      cheek: "#FFB5A7",
      tail: "#E84B35",
    },
    catMoods: ["snapped!", "looks crisp", "purr~", "say cheese ♥"],
  },
  {
    id: "audio",
    title: "Audio",
    badgeContent: <AudioLines className="h-3.5 w-3.5 stroke-[2.2]" />,
    badgeStyle: "bg-[#FFE5E0] text-[#E84B35]",
    catPalette: {
      body: "#EC6A80",
      ear: "#D6455E",
      earInner: "#FFE5E0",
      stripe: "#9E243B",
      cheek: "#FFC2CE",
      tail: "#D6455E",
    },
    catMoods: ["vibing ♪", "purr~", "good beat!", "meow ♪"],
  },
  {
    id: "video",
    title: "Video",
    badgeContent: <Video className="h-3.5 w-3.5 stroke-[2.2]" />,
    badgeStyle: "bg-[#FFE6D9] text-[#F28A32]",
    catPalette: {
      body: "#F59442",
      ear: "#F28A32",
      earInner: "#FFE6D9",
      stripe: "#BA5A10",
      cheek: "#EE624E",
      tail: "#F28A32",
    },
    catMoods: ["roll clip!", "action ✦", "purr~", "watching ♥"],
  },
  {
    id: "file",
    title: "Files",
    badgeContent: <FileText className="h-3.5 w-3.5 stroke-[2.2]" />,
    badgeStyle: "bg-[#FFF4D6] text-[#C4881A]",
    catPalette: {
      body: "#D9A438",
      ear: "#C4881A",
      earInner: "#FFF4D6",
      stripe: "#8D5E0C",
      cheek: "#EE624E",
      tail: "#C4881A",
    },
    catMoods: ["filed safe!", "purr~", "synced ✦", "all tidy ♥"],
  },
];

interface BoardLaneProps {
  lane: LaneDefinition;
  items: ClipboardItem[];
  canManage: boolean;
  isSelectMode: boolean;
  selectedItemIds: Set<string>;
  isActiveLane?: boolean;
  onSelectLane?: (laneId: ClipboardItemType) => void;
  onToggleSelectItem: (id: string) => void;
  onPinToggle: (item: ClipboardItem) => void;
  onEdit: (item: ClipboardItem) => void;
  onDelete: (item: ClipboardItem) => void;
  onShare?: (item: ClipboardItem) => void;
  onAddItem?: (laneId: string) => void;
  onSelectLaneItems?: (itemIds: string[]) => void;
  onBatchPin?: (items: ClipboardItem[]) => void;
  onMaximiseLane?: (laneId: ClipboardItemType) => void;
}

export function BoardLane({
  lane,
  items,
  canManage,
  isSelectMode,
  selectedItemIds,
  isActiveLane = false,
  onSelectLane,
  onToggleSelectItem,
  onPinToggle,
  onEdit,
  onDelete,
  onShare,
  onAddItem,
  onSelectLaneItems,
  onBatchPin,
  onMaximiseLane,
}: BoardLaneProps) {
  const scrollAreaRef = React.useRef<HTMLDivElement | null>(null);
  const [shelfReactionTick, setShelfReactionTick] = React.useState(0);
  const INITIAL_VISIBLE_CARDS = 12;
  const [visibleCount, setVisibleCount] = React.useState(INITIAL_VISIBLE_CARDS);

  React.useEffect(() => {
    setVisibleCount((prev) =>
      items.length <= INITIAL_VISIBLE_CARDS ? INITIAL_VISIBLE_CARDS : Math.max(prev, INITIAL_VISIBLE_CARDS)
    );
  }, [lane.id, items.length]);

  const visibleItems = React.useMemo(
    () => items.slice(0, visibleCount),
    [items, visibleCount]
  );
  const remainingCount = Math.max(0, items.length - visibleItems.length);

  const renderCard = (item: ClipboardItem) => {
    switch (lane.id) {
      case "code":
        return (
          <BoardCodeCard
            item={item}
            canManage={canManage}
            onPinToggle={onPinToggle}
            onEdit={onEdit}
            onDelete={onDelete}
            onShare={onShare}
          />
        );
      case "link":
        return (
          <BoardLinkCard
            item={item}
            canManage={canManage}
            onPinToggle={onPinToggle}
            onEdit={onEdit}
            onDelete={onDelete}
            onShare={onShare}
          />
        );
      case "image":
        return (
          <BoardImageCard
            item={item}
            canManage={canManage}
            onPinToggle={onPinToggle}
            onEdit={onEdit}
            onDelete={onDelete}
            onShare={onShare}
          />
        );
      case "audio":
        return (
          <BoardAudioCard
            item={item}
            canManage={canManage}
            onPinToggle={onPinToggle}
            onEdit={onEdit}
            onDelete={onDelete}
            onShare={onShare}
          />
        );
      case "video":
        return (
          <BoardVideoCard
            item={item}
            canManage={canManage}
            onPinToggle={onPinToggle}
            onEdit={onEdit}
            onDelete={onDelete}
            onShare={onShare}
          />
        );
      case "file":
        return (
          <BoardFileCard
            item={item}
            canManage={canManage}
            onPinToggle={onPinToggle}
            onEdit={onEdit}
            onDelete={onDelete}
            onShare={onShare}
          />
        );
      default:
        return (
          <BoardTextCard
            item={item}
            canManage={canManage}
            onPinToggle={onPinToggle}
            onEdit={onEdit}
            onDelete={onDelete}
            onShare={onShare}
          />
        );
    }
  };

  return (
    <div
      onClick={(e) => {
        e.stopPropagation();
        setShelfReactionTick((t) => t + 1);
        if (onSelectLane) onSelectLane(lane.id);
      }}
      onWheel={(e) => {
        const absX = Math.abs(e.deltaX);
        const absY = Math.abs(e.deltaY);
        // When hovering over a shelf and scrolling vertically (without Shift),
        // scroll ONLY this hovered shelf vertically instead of panning the whiteboard horizontally.
        if (absY >= absX && absY > 0 && !e.shiftKey) {
          e.stopPropagation();
          const target = e.target as HTMLElement | null;
          if (!target?.closest(".lane-cards-scroll") && scrollAreaRef.current) {
            scrollAreaRef.current.scrollTop += e.deltaY;
          }
        }
      }}
      className={cn(
        "board-lane-container snap-center md:snap-align-none relative flex flex-col w-[min(86vw,310px)] sm:w-[305px] md:w-[325px] lg:w-[340px] xl:w-[355px] shrink-0 h-full rounded-3xl bg-[#F2ECE3]/80 border p-3 select-none shadow-[inset_0_2px_4px_rgba(0,0,0,0.025),0_1px_2px_rgba(255,255,255,0.7)] transition-all cursor-default",
        isActiveLane
          ? "border-[#F28A32]/60 ring-2 ring-[#F28A32]/25 bg-[#EEE6DC]"
          : "border-[#E7E0D2]"
      )}
    >
      {/* Shelf Cat perched on the right end of this shelf in the shelf's color */}
      <div className="absolute -top-[48px] right-4 z-20">
        <SyncShelfCat
          size="shelf"
          palette={lane.catPalette}
          reactionTrigger={shelfReactionTick}
          isActive={isActiveLane}
          moods={lane.catMoods}
          ariaLabel={`${lane.title} shelf cat`}
          title={`${lane.title} shelf cat — hover to blink, click to react`}
          onCatClick={(e) => {
            e.stopPropagation();
            if (onSelectLane) onSelectLane(lane.id);
          }}
        />
      </div>
      {/* Lane Header */}
      <div className="flex items-center justify-between px-1.5 py-1.5 mb-2.5 shrink-0">
        <div className="flex items-center gap-2.5">
          {/* Circular Content Icon Badge */}
          <div
            className={cn(
              "h-7 w-7 rounded-full flex items-center justify-center shrink-0 shadow-2xs",
              lane.badgeStyle
            )}
          >
            {lane.badgeContent}
          </div>

          <div>
            <h3 className="text-xs font-bold text-[#151515] leading-none">
              {lane.title}
            </h3>
            <span className="text-[10.5px] text-[#77736D] leading-none mt-0.5 inline-block">
              {items.length} {items.length === 1 ? "item" : "items"}
              {isActiveLane && " • Active"}
            </span>
          </div>
        </div>

        {/* Lane 3-Dots Action Menu */}
        <LaneActionMenu
          lane={lane}
          items={items}
          canManage={canManage}
          onAddItem={onAddItem}
          onSelectLaneItems={onSelectLaneItems}
          onBatchPin={onBatchPin}
          onMaximiseLane={onMaximiseLane}
        />
      </div>

      {/* Lane Cards Scrollable Area */}
      <div
        ref={scrollAreaRef}
        className="lane-cards-scroll flex-1 overflow-y-auto overscroll-y-contain space-y-3 pr-0.5 pb-2 scrollbar-thin"
      >
        {items.length === 0 ? (
          <div className="h-44 flex flex-col items-center justify-center p-4 text-center rounded-2xl border border-dashed border-[#DDD6C8] text-[#77736D]/70 bg-[#FFFEFB]/40">
            <Inbox className="h-6 w-6 mb-2 opacity-40 text-[#77736D]" />
            <p className="text-xs font-semibold text-[#151515]/70">Empty lane</p>
            <p className="text-[10.5px] text-[#77736D] mt-1 max-w-[180px]">
              Paste or drop {lane.title.toLowerCase()} items onto the board
            </p>
          </div>
        ) : (
          <>
            {visibleItems.map((item) => {
              const isSelected = selectedItemIds.has(item.id);

              return (
                <div
                  key={item.id}
                  onClick={
                    isSelectMode ? () => onToggleSelectItem(item.id) : undefined
                  }
                  className={cn(
                    "relative transition-all",
                    isSelectMode && "cursor-pointer"
                  )}
                >
                  {/* Select Mode Checkbox Overlay */}
                  {isSelectMode && (
                    <div className="absolute top-2.5 left-2.5 z-20">
                      <div
                        className={cn(
                          "h-5 w-5 rounded-md border flex items-center justify-center shadow-xs transition-colors",
                          isSelected
                            ? "bg-[#F28A32] border-[#F28A32] text-white"
                            : "bg-white/90 border-[#D2CCC0] text-transparent hover:border-[#F28A32]"
                        )}
                      >
                        <Check className="h-3.5 w-3.5 stroke-[2.5]" />
                      </div>
                    </div>
                  )}

                  <div
                    className={cn(
                      "transition-transform",
                      isSelectMode && isSelected && "scale-[0.98] ring-2 ring-[#F28A32] rounded-2xl"
                    )}
                  >
                    {renderCard(item)}
                  </div>
                </div>
              );
            })}
            {remainingCount > 0 && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setVisibleCount((prev) => prev + INITIAL_VISIBLE_CARDS);
                }}
                className="w-full py-2 px-3 rounded-xl border border-[#DFD4C8]/80 bg-[#FAF6F1]/80 hover:bg-[#F3ECE4] text-[11px] font-bold text-[#6E6359] transition-colors shadow-xs"
              >
                Load {Math.min(INITIAL_VISIBLE_CARDS, remainingCount)} more cards ({remainingCount} remaining)
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}
