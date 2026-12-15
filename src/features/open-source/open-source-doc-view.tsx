"use client";

import * as React from "react";
import {
  BookOpen,
  Check,
  Copy,
  ExternalLink,
  GitBranch,
  Scale,
  Terminal,
} from "lucide-react";
import { cn } from "@/lib/utils";

const GITHUB_REPO_URL = "https://github.com/GeorgeShaijuu/syncshelf";
const GITHUB_CLONE_URL = "https://github.com/GeorgeShaijuu/syncshelf.git";

const CAT_MOODS = [
  "purr~ synced in real time",
  "meow! bench #2 approved",
  "git commit -m 'nap time'",
  "still faster than scrolling whatsapp",
  "star the repo on github!",
];

function BackbencherCat() {
  const [isHovered, setIsHovered] = React.useState(false);
  const [clickCount, setClickCount] = React.useState(0);
  const [isPurring, setIsPurring] = React.useState(false);
  const timerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  React.useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const handleCatClick = () => {
    setClickCount((c) => c + 1);
    setIsPurring(true);
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      setIsPurring(false);
    }, 2400);
  };

  const activeReaction = isHovered || isPurring;
  const activeMood =
    clickCount > 0
      ? CAT_MOODS[(clickCount - 1) % CAT_MOODS.length]
      : "purr~ hello there";

  return (
    <div className="relative inline-flex flex-col items-center select-none">
      {/* Speech Bubble shown on hover or click */}
      <div
        className={cn(
          "pointer-events-none mb-1.5 rounded-full border border-[#F5C6A3] bg-[#FFFEFA] px-3 py-1 text-[11px] font-semibold text-[#A65E26] shadow-[0_6px_16px_rgba(245,139,53,0.16)] whitespace-nowrap transition-all duration-200",
          activeReaction
            ? "opacity-100 translate-y-0 scale-100"
            : "opacity-0 translate-y-1.5 scale-95"
        )}
      >
        {activeMood}
      </div>

      {/* Interactive Cat Button */}
      <button
        type="button"
        onClick={handleCatClick}
        onMouseEnter={() => setIsHovered(true)}
        onMouseLeave={() => setIsHovered(false)}
        aria-label="Pet the SyncShelf backbencher cat"
        title="Hover or click the cat!"
        className={cn(
          "group relative flex items-center justify-center rounded-2xl p-2 transition-all duration-300 ease-out cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F58B35]/50",
          isPurring
            ? "-translate-y-1.5 scale-110 bg-[#FFE4D0]/60 shadow-[0_12px_28px_rgba(245,139,53,0.25)]"
            : isHovered
            ? "-translate-y-1 scale-105 bg-[#FFF4E8] shadow-[0_10px_22px_rgba(245,139,53,0.18)]"
            : "hover:bg-[#FFF4E8]/70"
        )}
      >
        {/* Tiny Floating Heart when clicked */}
        <span
          className={cn(
            "pointer-events-none absolute -top-1 right-1 text-xs text-[#EE624E] transition-all duration-300",
            isPurring
              ? "opacity-100 -translate-y-2 scale-110"
              : "opacity-0 translate-y-0 scale-75"
          )}
          aria-hidden="true"
        >
          ♥
        </span>

        {/* Custom Warm Ginger & Cream SVG Cat */}
        <svg
          width="74"
          height="68"
          viewBox="0 0 84 76"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          className="overflow-visible"
        >
          {/* Tail - swishes upward on hover/click */}
          <path
            d="M61 58 C73 56, 78 44, 71 35 C68 31, 65 34, 67 38 C71 44, 68 51, 59 52"
            stroke="#F58B35"
            strokeWidth="6.5"
            strokeLinecap="round"
            style={{ transformOrigin: "60px 55px" }}
            className={cn(
              "transition-transform duration-300 ease-out",
              isPurring
                ? "-rotate-12"
                : isHovered
                ? "-rotate-6"
                : "rotate-0"
            )}
          />

          {/* Soft Shadow */}
          <ellipse cx="40" cy="68" rx="22" ry="4" fill="#EDE5D9" />

          {/* Body */}
          <ellipse
            cx="40"
            cy="52"
            rx="19"
            ry="15"
            fill="#F99849"
            stroke="#24211F"
            strokeWidth="2.2"
          />
          {/* Cream Belly Patch */}
          <ellipse cx="40" cy="54" rx="10" ry="9" fill="#FFFEFA" />

          {/* Left Ear */}
          <path
            d="M22 25 L19 9 L33 18 Z"
            fill="#F58B35"
            stroke="#24211F"
            strokeWidth="2.2"
            strokeLinejoin="round"
            className={cn(
              "origin-[25px_22px] transition-transform duration-200",
              activeReaction ? "-rotate-6" : "rotate-0"
            )}
          />
          <path d="M23 22 L21.5 13 L30 18.5 Z" fill="#FFDDC5" />

          {/* Right Ear */}
          <path
            d="M58 25 L61 9 L47 18 Z"
            fill="#F58B35"
            stroke="#24211F"
            strokeWidth="2.2"
            strokeLinejoin="round"
            className={cn(
              "origin-[55px_22px] transition-transform duration-200",
              activeReaction ? "rotate-6" : "rotate-0"
            )}
          />
          <path d="M57 22 L58.5 13 L50 18.5 Z" fill="#FFDDC5" />

          {/* Head */}
          <ellipse
            cx="40"
            cy="31"
            rx="21"
            ry="17"
            fill="#F99849"
            stroke="#24211F"
            strokeWidth="2.2"
          />

          {/* Forehead Stripes */}
          <path
            d="M36 16.5 L36 20 M40 15.5 L40 20.5 M44 16.5 L44 20"
            stroke="#D96B1B"
            strokeWidth="2"
            strokeLinecap="round"
          />

          {/* Cream Muzzle */}
          <ellipse cx="40" cy="36" rx="10.5" ry="7.5" fill="#FFFEFA" />

          {/* Eyes: happy curved eyes on hover/click, bright round eyes at rest */}
          {activeReaction ? (
            <>
              <path
                d="M27.5 29.5 Q31 25.5 34.5 29.5"
                stroke="#24211F"
                strokeWidth="2.4"
                strokeLinecap="round"
              />
              <path
                d="M45.5 29.5 Q49 25.5 52.5 29.5"
                stroke="#24211F"
                strokeWidth="2.4"
                strokeLinecap="round"
              />
            </>
          ) : (
            <>
              <circle cx="31" cy="29" r="2.7" fill="#24211F" />
              <circle cx="30" cy="28" r="0.9" fill="#FFFEFA" />
              <circle cx="49" cy="29" r="2.7" fill="#24211F" />
              <circle cx="48" cy="28" r="0.9" fill="#FFFEFA" />
            </>
          )}

          {/* Rosy Cheeks */}
          <ellipse
            cx="25.5"
            cy="34"
            rx="3.2"
            ry="1.9"
            fill="#EE624E"
            className={cn(
              "transition-opacity duration-200",
              activeReaction ? "opacity-55" : "opacity-25"
            )}
          />
          <ellipse
            cx="54.5"
            cy="34"
            rx="3.2"
            ry="1.9"
            fill="#EE624E"
            className={cn(
              "transition-opacity duration-200",
              activeReaction ? "opacity-55" : "opacity-25"
            )}
          />

          {/* Nose & Smile */}
          <polygon points="38.2,33.5 41.8,33.5 40,35.8" fill="#EE624E" />
          <path
            d="M36.5 37.5 Q38.2 39.5 40 37.2 Q41.8 39.5 43.5 37.5"
            stroke="#24211F"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          {/* Whiskers */}
          <path
            d="M16 31 L24 32.5 M15.5 35.5 L24 35.5"
            stroke="#24211F"
            strokeWidth="1.5"
            strokeLinecap="round"
            opacity="0.7"
          />
          <path
            d="M64 31 L56 32.5 M64.5 35.5 L56 35.5"
            stroke="#24211F"
            strokeWidth="1.5"
            strokeLinecap="round"
            opacity="0.7"
          />

          {/* Front Paws resting on document ledge */}
          <ellipse
            cx="32"
            cy="64.5"
            rx="5.2"
            ry="3.6"
            fill="#FFFEFA"
            stroke="#24211F"
            strokeWidth="2"
          />
          <ellipse
            cx="48"
            cy="64.5"
            rx="5.2"
            ry="3.6"
            fill="#FFFEFA"
            stroke="#24211F"
            strokeWidth="2"
          />
        </svg>
      </button>
    </div>
  );
}

export function OpenSourceDocView() {
  const [copiedClone, setCopiedClone] = React.useState(false);

  const cloneCommand = `git clone ${GITHUB_CLONE_URL}`;

  const handleCopyClone = async () => {
    try {
      await navigator.clipboard.writeText(cloneCommand);
      setCopiedClone(true);
      setTimeout(() => setCopiedClone(false), 1800);
    } catch {
      // Clipboard write unavailable
    }
  };

  return (
    <article className="w-full max-w-4xl mx-auto pb-8 animate-in fade-in-50 duration-200">
      {/* Main Document Sheet */}
      <div className="clay-surface px-5 py-7 sm:px-10 sm:py-10 space-y-8">
        {/* Document Header */}
        <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-5 pb-6 border-b border-[#EDE5D9]">
          <div className="space-y-2.5 min-w-0">
            <div className="inline-flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-[#F58B35]">
              <BookOpen className="h-3.5 w-3.5" />
              <span>Open Source Document</span>
              <span className="text-[#AAA197]">&bull;</span>
              <span className="text-[#817A72]">MIT License</span>
            </div>

            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[#24211F]">
              SyncShelf, Now Open Source
            </h1>

            <p className="text-sm text-[#736B63] leading-relaxed max-w-xl">
              Documentation, architecture notes, and the story of how a backbench Python class workaround grew into a real-time collaborative clipboard.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <a
              href={GITHUB_REPO_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="clay-btn-primary h-9 px-4 text-xs font-bold inline-flex items-center gap-2"
            >
              <GitBranch className="h-3.5 w-3.5" />
              <span>View on GitHub</span>
              <ExternalLink className="h-3 w-3 opacity-85" />
            </a>
          </div>
        </header>

        {/* Section 1: Origin Story — Natural flowing prose without highlight boxes */}
        <section className="space-y-4 text-[14.5px] sm:text-[15px] leading-[1.8] text-[#35302C]">
          <h2 className="text-lg sm:text-xl font-bold text-[#24211F] tracking-tight">
            How It Started
          </h2>

          <p>
            SyncShelf began on the last two benches of a Python class. One of the sharper students at the back would type out the solution on his laptop and drop it into the class WhatsApp group, or send it over using Blip and quick Bitly links so the rest of us on the last benches could catch up during lab.
          </p>

          <p>
            That worked fine for a one-off paste, until you actually needed to work together. Bitly links were static once shared, Blip transfers piled up as separate files, and WhatsApp chats quickly buried the latest snippet under dozens of replies. Whenever someone spotted a bug or tweaked two lines of code, everyone else was still staring at an older version with no way to edit together in one place.
          </p>

          <p>
            So the backbenchers set out to build the tool they wished was already open on their screens: a shared clipboard that syncs in real time, lets you grant edit access when needed, keeps notes, code, links, images, and files organized on one canvas, and stays simple enough to actually use every day.
          </p>
        </section>

        <hr className="border-[#EDE5D9]" />

        {/* Section 2: Open Source & Repository */}
        <section className="space-y-4 text-[14.5px] sm:text-[15px] leading-[1.8] text-[#35302C]">
          <h2 className="text-lg sm:text-xl font-bold text-[#24211F] tracking-tight">
            Open Source &amp; Repository
          </h2>

          <p>
            As a project idea, SyncShelf is now completely open source under the{" "}
            <span className="font-semibold text-[#24211F]">MIT License</span>. You can read every route, inspect the security model, self-host your own instance, or contribute fixes and new shelf ideas directly on GitHub:
          </p>

          <p className="text-sm font-mono break-all">
            <a
              href={GITHUB_REPO_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 font-semibold text-[#F58B35] hover:underline"
            >
              <span>{GITHUB_CLONE_URL}</span>
              <ExternalLink className="h-3.5 w-3.5 shrink-0" />
            </a>
          </p>

          {/* Clone Command */}
          <div className="space-y-2 pt-1">
            <div className="flex items-center justify-between text-xs font-semibold text-[#817A72]">
              <span className="inline-flex items-center gap-1.5">
                <Terminal className="h-3.5 w-3.5 text-[#F58B35]" />
                <span>Quick local setup</span>
              </span>
              <button
                type="button"
                onClick={handleCopyClone}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#24211F] hover:text-[#F58B35] transition-colors cursor-pointer"
              >
                {copiedClone ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                    <span className="text-emerald-600">Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    <span>Copy clone command</span>
                  </>
                )}
              </button>
            </div>

            <pre className="rounded-2xl bg-[#1C1C23] text-[#F5EFE5] p-4 font-mono text-xs leading-relaxed overflow-x-auto border border-black/15">
              <code>{`git clone ${GITHUB_CLONE_URL}
cd syncshelf
npm install
cp .env.example .env.local
npm run dev`}</code>
            </pre>
          </div>
        </section>

        <hr className="border-[#EDE5D9]" />

        {/* Section 3: Architecture & Stack Overview */}
        <section className="space-y-4 text-[14.5px] sm:text-[15px] leading-[1.8] text-[#35302C]">
          <h2 className="text-lg sm:text-xl font-bold text-[#24211F] tracking-tight">
            How SyncShelf Works
          </h2>

          <p>
            Every workspace in SyncShelf is built around a server-validated write pipeline: browser clients sync state optimistically and subscribe to Firestore listeners and Server-Sent Events (SSE), while all writes go through authenticated Next.js API handlers validated with Zod before touching Firestore or Cloudflare R2.
          </p>

          <div className="overflow-x-auto pt-1">
            <table className="w-full text-left border-collapse text-xs sm:text-sm">
              <thead>
                <tr className="border-b border-[#EDE5D9] text-[#817A72] text-xs uppercase tracking-wider">
                  <th className="py-2.5 pr-4 font-bold">Layer</th>
                  <th className="py-2.5 font-bold">Technology</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EDE5D9]/70 text-[#35302C]">
                <tr>
                  <td className="py-2.5 pr-4 font-semibold text-[#24211F]">Framework</td>
                  <td className="py-2.5">Next.js 15 (App Router), React 19, TypeScript</td>
                </tr>
                <tr>
                  <td className="py-2.5 pr-4 font-semibold text-[#24211F]">Database &amp; Realtime</td>
                  <td className="py-2.5">Cloud Firestore listeners + SSE collaboration stream</td>
                </tr>
                <tr>
                  <td className="py-2.5 pr-4 font-semibold text-[#24211F]">Auth &amp; Security</td>
                  <td className="py-2.5">Firebase Auth + server-side Zod &amp; RBAC verification</td>
                </tr>
                <tr>
                  <td className="py-2.5 pr-4 font-semibold text-[#24211F]">Media Storage</td>
                  <td className="py-2.5">Cloudflare R2 private S3 bucket with presigned URLs</td>
                </tr>
                <tr>
                  <td className="py-2.5 pr-4 font-semibold text-[#24211F]">Caching &amp; Rate Limits</td>
                  <td className="py-2.5">Upstash Redis with local client cache fallback</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        <hr className="border-[#EDE5D9]" />

        {/* Document Sign-off + Interactive Cat */}
        <footer className="flex flex-col-reverse sm:flex-row items-center justify-between gap-6 pt-2">
          <div className="space-y-2 text-center sm:text-left">
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#817A72]">
              <Scale className="h-3.5 w-3.5 text-[#F58B35]" />
              <span>Released under the MIT License</span>
            </div>
            <p className="text-xs text-[#817A72] max-w-md leading-relaxed">
              Pull requests, bug reports, and ideas from fellow backbenchers are always welcome. Run{" "}
              <code className="font-mono text-[11px] bg-[#F5EFE5] px-1.5 py-0.5 rounded text-[#24211F]">
                npm run typecheck
              </code>{" "}
              and{" "}
              <code className="font-mono text-[11px] bg-[#F5EFE5] px-1.5 py-0.5 rounded text-[#24211F]">
                npm test
              </code>{" "}
              before opening a PR.
            </p>
          </div>

          <BackbencherCat />
        </footer>
      </div>
    </article>
  );
}
