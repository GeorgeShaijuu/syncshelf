"use client";

import * as React from "react";
import { cn } from "@/lib/utils";

export interface CatPalette {
  body: string;
  ear: string;
  earInner: string;
  stripe: string;
  cheek: string;
  tail: string;
  stroke?: string;
}

export const DEFAULT_CAT_PALETTE: CatPalette = {
  body: "#F99849",
  ear: "#F58B35",
  earInner: "#FFDDC5",
  stripe: "#C7631A",
  cheek: "#EE624E",
  tail: "#F58B35",
  stroke: "#24211F",
};

const DEFAULT_MOODS = [
  "purr~",
  "wink ✦",
  "meow!",
  "cozy ♥",
];

interface SyncShelfCatProps {
  size?: "sm" | "md" | "shelf" | "lg";
  palette?: CatPalette;
  reactionTrigger?: number;
  isActive?: boolean;
  showBubble?: boolean;
  moods?: string[];
  className?: string;
  ariaLabel?: string;
  title?: string;
  onCatClick?: (e: React.MouseEvent) => void;
}

/**
 * Tactile SyncShelf cat component.
 * Reacts smoothly in place on hover, click, or external shelf-click triggers
 * without jarring layout movement.
 */
export function SyncShelfCat({
  size = "md",
  palette = DEFAULT_CAT_PALETTE,
  reactionTrigger = 0,
  isActive = false,
  showBubble = true,
  moods = DEFAULT_MOODS,
  className,
  ariaLabel = "Interact with SyncShelf cat",
  title = "Hover or click the cat",
  onCatClick,
}: SyncShelfCatProps) {
  const [isHovered, setIsHovered] = React.useState(false);
  const [clickCount, setClickCount] = React.useState(0);
  const [isReacting, setIsReacting] = React.useState(false);
  const timerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const prevTriggerRef = React.useRef(reactionTrigger);

  const triggerReaction = React.useCallback(() => {
    setClickCount((c) => c + 1);
    setIsReacting(true);
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      setIsReacting(false);
    }, 1700);
  }, []);

  // Respond when parent shelf is clicked
  React.useEffect(() => {
    if (reactionTrigger !== prevTriggerRef.current) {
      prevTriggerRef.current = reactionTrigger;
      if (reactionTrigger > 0) {
        triggerReaction();
      }
    }
  }, [reactionTrigger, triggerReaction]);

  React.useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const handleClick = (e: React.MouseEvent) => {
    triggerReaction();
    if (onCatClick) {
      onCatClick(e);
    }
  };

  // Cycle through 4 distinct facial expressions on click:
  // 0 = Happy Purr (^ ^), 1 = Playful Wink (^ •), 2 = Curious Peek (wide alert), 3 = Cozy Heart (relaxed blink)
  const moodIndex = clickCount > 0 ? (clickCount - 1) % 4 : 0;
  const activeMood =
    clickCount > 0 ? moods[(clickCount - 1) % moods.length] : "purr~";

  const dimensions =
    size === "sm"
      ? { width: 40, height: 34 }
      : size === "md"
      ? { width: 58, height: 52 }
      : size === "shelf"
      ? { width: 80, height: 68 }
      : { width: 82, height: 74 };

  const strokeColor = palette.stroke || "#24211F";
  const glyph =
    moodIndex === 0 ? "♪" : moodIndex === 1 ? "✦" : moodIndex === 2 ? "!" : "♥";

  return (
    <span
      className={cn(
        "relative inline-flex items-center justify-center select-none",
        className
      )}
    >
      {/* Floating Speech / Reaction Bubble anchored cleanly above without layout shift */}
      {showBubble && (
        <span
          className={cn(
            "pointer-events-none absolute left-1/2 -translate-x-1/2 rounded-full border border-[#EDE5D9] bg-[#FFFEFA] font-semibold text-[#24211F] shadow-[0_4px_12px_rgba(36,33,31,0.12)] whitespace-nowrap transition-all duration-200 z-30",
            size === "sm"
              ? "bottom-full mb-0.5 px-2 py-0.5 text-[9.5px]"
              : size === "shelf"
              ? "bottom-full mb-0.5 px-2.5 py-0.5 text-[10px]"
              : "bottom-full mb-1.5 px-2.5 py-1 text-[11px]",
            isReacting || isHovered
              ? "opacity-100 translate-y-0 scale-100"
              : "opacity-0 translate-y-1 scale-95"
          )}
        >
          {isReacting ? activeMood : isActive ? "watching shelf" : "purr~"}
        </span>
      )}

      {/* Subtle Floating Reaction Glyph on Click (stays in place, fades up gently) */}
      {isReacting && (
        <span
          key={clickCount}
          aria-hidden="true"
          className={cn(
            "pointer-events-none absolute -top-2 right-0 font-bold text-[#EE624E] animate-cat-glyph z-30",
            size === "sm" ? "text-[10px]" : "text-xs"
          )}
        >
          {glyph}
        </span>
      )}

      <button
        type="button"
        onClick={handleClick}
        onMouseEnter={() => setIsHovered(true)}
        onMouseLeave={() => setIsHovered(false)}
        aria-label={ariaLabel}
        title={title}
        className="group relative inline-flex items-center justify-center rounded-xl p-0.5 transition-all duration-200 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F58B35]/50"
      >
        <svg
          width={dimensions.width}
          height={dimensions.height}
          viewBox="0 0 84 74"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          className={cn(
            "overflow-visible transition-[filter] duration-200",
            (isHovered || isReacting || isActive) &&
              "drop-shadow-[0_4px_10px_rgba(36,33,31,0.14)]"
          )}
        >
          {/* Tail - gentle swish in place */}
          <path
            d="M60 56 C72 54, 77 43, 70 34 C67 30, 64 33, 66 37 C70 43, 67 49, 58 50"
            stroke={palette.tail}
            strokeWidth="6.5"
            strokeLinecap="round"
            style={{ transformOrigin: "59px 53px" }}
            className={cn(
              "transition-transform duration-300 ease-out",
              isReacting
                ? "animate-cat-tail"
                : isHovered
                ? "-rotate-6"
                : "rotate-0"
            )}
          />

          {/* Body */}
          <ellipse
            cx="40"
            cy="51"
            rx="19"
            ry="14.5"
            fill={palette.body}
            stroke={strokeColor}
            strokeWidth="2.4"
          />
          <ellipse cx="40" cy="53" rx="9.5" ry="8.5" fill="#FFFEFA" opacity="0.92" />

          {/* Left Ear */}
          <path
            d="M22 25 L19 9 L33 18 Z"
            fill={palette.ear}
            stroke={strokeColor}
            strokeWidth="2.4"
            strokeLinejoin="round"
            style={{ transformOrigin: "26px 22px" }}
            className={cn(
              "transition-transform duration-200",
              isReacting ? "-rotate-8" : isHovered ? "-rotate-4" : "rotate-0"
            )}
          />
          <path d="M23 22 L21.5 13 L30 18.5 Z" fill={palette.earInner} />

          {/* Right Ear */}
          <path
            d="M58 25 L61 9 L47 18 Z"
            fill={palette.ear}
            stroke={strokeColor}
            strokeWidth="2.4"
            strokeLinejoin="round"
            style={{ transformOrigin: "54px 22px" }}
            className={cn(
              "transition-transform duration-200",
              isReacting ? "rotate-8" : isHovered ? "rotate-4" : "rotate-0"
            )}
          />
          <path d="M57 22 L58.5 13 L50 18.5 Z" fill={palette.earInner} />

          {/* Head */}
          <ellipse
            cx="40"
            cy="31"
            rx="21"
            ry="16.5"
            fill={palette.body}
            stroke={strokeColor}
            strokeWidth="2.4"
          />

          {/* Forehead Stripes */}
          <path
            d="M36 16.5 L36 20 M40 15.5 L40 20.5 M44 16.5 L44 20"
            stroke={palette.stripe}
            strokeWidth="2.2"
            strokeLinecap="round"
          />

          {/* Cream Muzzle */}
          <ellipse cx="40" cy="36" rx="10" ry="7" fill="#FFFEFA" opacity="0.95" />

          {/* Eyes */}
          {isReacting && moodIndex === 0 ? (
            /* Happy Purr (^ ^) */
            <>
              <path
                d="M27.5 29.5 Q31 25.5 34.5 29.5"
                stroke={strokeColor}
                strokeWidth="2.5"
                strokeLinecap="round"
              />
              <path
                d="M45.5 29.5 Q49 25.5 52.5 29.5"
                stroke={strokeColor}
                strokeWidth="2.5"
                strokeLinecap="round"
              />
            </>
          ) : isReacting && moodIndex === 1 ? (
            /* Playful Wink (^ •) */
            <>
              <path
                d="M27.5 29.5 Q31 25.5 34.5 29.5"
                stroke={strokeColor}
                strokeWidth="2.5"
                strokeLinecap="round"
              />
              <circle cx="49" cy="29" r="3" fill={strokeColor} />
              <circle cx="48" cy="28" r="1" fill="#FFFEFA" />
            </>
          ) : isReacting && moodIndex === 2 ? (
            /* Curious Peek (bright wide alert eyes) */
            <>
              <circle cx="31" cy="28.5" r="3.6" fill={strokeColor} />
              <circle cx="30" cy="27.2" r="1.25" fill="#FFFEFA" />
              <circle cx="49" cy="28.5" r="3.6" fill={strokeColor} />
              <circle cx="48" cy="27.2" r="1.25" fill="#FFFEFA" />
            </>
          ) : isReacting && moodIndex === 3 ? (
            /* Cozy Heart (soft happy u u) */
            <>
              <path
                d="M27.5 28.5 Q31 32 34.5 28.5"
                stroke={strokeColor}
                strokeWidth="2.4"
                strokeLinecap="round"
              />
              <path
                d="M45.5 28.5 Q49 32 52.5 28.5"
                stroke={strokeColor}
                strokeWidth="2.4"
                strokeLinecap="round"
              />
            </>
          ) : isHovered ? (
            /* Blinking Eyes on Hover */
            <>
              <g
                style={{ transformOrigin: "31px 29px" }}
                className="animate-cat-blink"
              >
                <circle cx="31" cy="29" r="3" fill={strokeColor} />
                <circle cx="30" cy="27.8" r="1" fill="#FFFEFA" />
              </g>
              <g
                style={{ transformOrigin: "49px 29px" }}
                className="animate-cat-blink"
              >
                <circle cx="49" cy="29" r="3" fill={strokeColor} />
                <circle cx="48" cy="27.8" r="1" fill="#FFFEFA" />
              </g>
            </>
          ) : (
            /* Resting Eyes */
            <>
              <circle cx="31" cy="29.2" r="2.6" fill={strokeColor} />
              <circle cx="30.2" cy="28.2" r="0.85" fill="#FFFEFA" />
              <circle cx="49" cy="29.2" r="2.6" fill={strokeColor} />
              <circle cx="48.2" cy="28.2" r="0.85" fill="#FFFEFA" />
            </>
          )}

          {/* Cheeks */}
          <ellipse
            cx="25.5"
            cy="34"
            rx="3.2"
            ry="1.8"
            fill={palette.cheek}
            className={cn(
              "transition-opacity duration-200",
              isReacting || isHovered ? "opacity-60" : "opacity-25"
            )}
          />
          <ellipse
            cx="54.5"
            cy="34"
            rx="3.2"
            ry="1.8"
            fill={palette.cheek}
            className={cn(
              "transition-opacity duration-200",
              isReacting || isHovered ? "opacity-60" : "opacity-25"
            )}
          />

          {/* Nose & Mouth */}
          <polygon points="38.2,33.5 41.8,33.5 40,35.8" fill={palette.cheek} />
          {isReacting && (moodIndex === 1 || moodIndex === 2) ? (
            /* Tiny open meow mouth */
            <ellipse cx="40" cy="38.2" rx="2.1" ry="2.2" fill="#EE624E" stroke={strokeColor} strokeWidth="1.4" />
          ) : (
            <path
              d="M36.5 37.5 Q38.2 39.5 40 37.2 Q41.8 39.5 43.5 37.5"
              stroke={strokeColor}
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}

          {/* Whiskers */}
          <path
            d="M16 31 L24 32.5 M15.5 35.5 L24 35.5"
            stroke={strokeColor}
            strokeWidth="1.6"
            strokeLinecap="round"
            opacity="0.7"
          />
          <path
            d="M64 31 L56 32.5 M64.5 35.5 L56 35.5"
            stroke={strokeColor}
            strokeWidth="1.6"
            strokeLinecap="round"
            opacity="0.7"
          />

          {/* Front Paws */}
          <ellipse
            cx="32"
            cy="64"
            rx="5.2"
            ry="3.6"
            fill="#FFFEFA"
            stroke={strokeColor}
            strokeWidth="2.1"
          />
          <ellipse
            cx="48"
            cy="64"
            rx="5.2"
            ry="3.6"
            fill="#FFFEFA"
            stroke={strokeColor}
            strokeWidth="2.1"
          />
        </svg>
      </button>
    </span>
  );
}
