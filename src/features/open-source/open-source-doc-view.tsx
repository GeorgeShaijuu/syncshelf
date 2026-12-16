"use client";

import * as React from "react";
import {
  Check,
  Copy,
  ExternalLink,
  FileText,
  GitBranch,
  Heart,
} from "lucide-react";
import { SyncShelfCat } from "@/components/ui/syncshelf-cat";

const GITHUB_REPO_URL = "https://github.com/GeorgeShaijuu/syncshelf";
const GITHUB_CLONE_URL = "https://github.com/GeorgeShaijuu/syncshelf.git";

const DOC_SECTIONS = [
  { id: "story", label: "Why SyncShelf Exists" },
  { id: "open-source", label: "Open Source & Repo" },
  { id: "quick-start", label: "Local Setup" },
  { id: "architecture", label: "System Architecture" },
  { id: "contributing", label: "Contributing" },
];

export function OpenSourceDocView({
  maxWidthClass = "max-w-5xl",
  embedded = false,
}: {
  maxWidthClass?: string;
  embedded?: boolean;
}) {
  const [copiedClone, setCopiedClone] = React.useState(false);
  const [selectedSection, setSelectedSection] = React.useState<string>();
  const documentPane = React.useRef<HTMLElement>(null);
  const sectionId = (id: string) => embedded ? `embedded-doc-${id}` : id;

  const handleSectionClick = (event: React.MouseEvent<HTMLAnchorElement>, id: string) => {
    if (!embedded || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;

    const pane = documentPane.current;
    const topic = pane?.querySelector<HTMLElement>(`#${sectionId(id)}`);
    if (!pane || !topic) return;

    event.preventDefault();
    const top = pane.scrollTop + topic.getBoundingClientRect().top - pane.getBoundingClientRect().top;
    pane.scrollTo({ top: top - pane.clientTop - 20 });
    setSelectedSection(id);
  };

  const handleCopyClone = async () => {
    try {
      await navigator.clipboard.writeText(`git clone ${GITHUB_CLONE_URL}`);
      setCopiedClone(true);
      setTimeout(() => setCopiedClone(false), 1800);
    } catch {
      // Clipboard write unavailable
    }
  };

  return (
    <div className={`w-full ${maxWidthClass} mx-auto pb-10 animate-in fade-in-50 duration-200`}>
      <div className={`flex flex-col lg:flex-row items-start ${embedded ? "gap-4 lg:gap-8" : "gap-8"}`}>
        {/* Left Documentation Outline Sidebar (desktop) / Jump Strip (mobile) */}
        <aside className={`w-full lg:w-52 shrink-0 space-y-4 ${embedded ? "" : "lg:sticky lg:top-24"}`}>
          <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-[#817A72] px-1">
            <FileText className="h-3.5 w-3.5 text-[#F58B35]" />
            <span>Documentation</span>
          </div>

          <nav
            aria-label="Document sections"
            className={`flex lg:flex-col gap-1.5 ${embedded ? "flex-wrap" : "overflow-x-auto lg:overflow-visible pb-1 lg:pb-0 no-scrollbar"}`}
          >
            {DOC_SECTIONS.map((sec) => (
              <a
                key={sec.id}
                href={embedded ? `/open-source#${sec.id}` : `#${sec.id}`}
                onClick={(event) => handleSectionClick(event, sec.id)}
                aria-current={embedded && selectedSection === sec.id ? "location" : undefined}
                className="shrink-0 rounded-lg px-2.5 py-1.5 text-xs font-medium text-[#736B63] hover:text-[#24211F] hover:bg-[#EFE8DC]/70 transition-colors border border-transparent hover:border-[#E5DDD0] whitespace-nowrap aria-[current=location]:border-[#E5DDD0] aria-[current=location]:bg-[#EFE8DC] aria-[current=location]:text-[#24211F]"
              >
                {sec.label}
              </a>
            ))}
          </nav>

          <div className="hidden lg:block pt-3 border-t border-[#E5DDD0] space-y-2.5 px-1">
            <div className="text-[11px] font-semibold text-[#817A72]">
              Source Code
            </div>
            <a
              href={GITHUB_REPO_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#24211F] hover:text-[#F58B35] transition-colors"
            >
              <GitBranch className="h-3.5 w-3.5 text-[#F58B35]" />
              <span>GitHub Repository</span>
              <ExternalLink className="h-3 w-3 opacity-60" />
            </a>
            <div className="text-[11px] text-[#817A72]">License: MIT</div>
          </div>
        </aside>

        {/* Main Documentation Paper */}
        <article
          ref={documentPane}
          tabIndex={embedded ? 0 : undefined}
          aria-label={embedded ? "SyncShelf documentation" : undefined}
          className={`min-w-0 w-full rounded-2xl border border-[#E7E0D2] bg-[#FFFEFA] px-6 py-7 sm:px-10 sm:py-9 shadow-[0_6px_24px_rgba(36,33,31,0.04)] space-y-8 ${embedded ? "lg:flex-1 h-[min(28rem,62dvh)] sm:h-[min(32rem,66dvh)] overflow-y-auto overscroll-y-contain [scrollbar-gutter:stable]" : "flex-1"}`}
        >
          {/* Doc Title Header */}
          <header className="pb-6 border-b border-[#EDE5D9] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2 text-xs text-[#817A72] font-mono">
                <span>docs</span>
                <span>/</span>
                <span className="text-[#24211F] font-semibold">open-source</span>
                <span className="ml-1 rounded-md bg-[#F5EFE5] px-2 py-0.5 text-[11px] font-sans font-semibold text-[#736B63] border border-[#EDE5D9]">
                  MIT
                </span>
              </div>
              <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#24211F]">
                SyncShelf Documentation
              </h1>
            </div>

            <div className="flex items-center gap-3 self-start sm:self-center">
              <a
                href={GITHUB_REPO_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5DDD0] bg-[#FAF7F0] hover:bg-[#F5EFE5] px-3.5 py-2 text-xs font-semibold text-[#24211F] transition-colors"
              >
                <GitBranch className="h-3.5 w-3.5 text-[#F58B35]" />
                <span>GitHub</span>
                <ExternalLink className="h-3 w-3 text-[#817A72]" />
              </a>
            </div>
          </header>

          {/* 1. Why SyncShelf Exists */}
          <section
            id={sectionId("story")}
            className="scroll-mt-20 space-y-3.5 text-[14.5px] sm:text-[15px] leading-[1.78] text-[#35302C]"
          >
            <h2 className="text-lg font-bold text-[#24211F] tracking-tight">
              Why SyncShelf Exists
            </h2>

            <p>
              SyncShelf started on the last two benches of a Python class. One of the sharper students at the back used to type out the code and drop it into the class WhatsApp group, or send it across via Blip and quick Bitly links so the rest of us could follow along during lab.
            </p>

            <p>
              It worked well enough for sending something once, until anyone needed to collaborate. Bitly links stayed static after you shared them, Blip transfers stacked up as separate files, and WhatsApp chats quickly buried the right version under replies. The moment someone spotted a bug or changed two lines, half the bench was still copying an outdated snippet.
            </p>

            <p>
              The backbenchers wanted a clipboard built for how they actually worked: a shared shelf that syncs in real time, lets you hand over edit access to the people sitting next to you, and keeps code, notes, links, images, and files in one place.
            </p>
          </section>

          <hr className="border-[#EDE5D9]" />

          {/* 2. Open Source & Repository */}
          <section
            id={sectionId("open-source")}
            className="scroll-mt-20 space-y-3.5 text-[14.5px] sm:text-[15px] leading-[1.78] text-[#35302C]"
          >
            <h2 className="text-lg font-bold text-[#24211F] tracking-tight">
              Open Source &amp; Repository
            </h2>

            <p>
              SyncShelf is now an open-source project released under the{" "}
              <code className="font-mono text-[13px] bg-[#F5EFE5] px-1.5 py-0.5 rounded text-[#24211F]">
                MIT
              </code>{" "}
              license. The full codebase, Firestore rules, API handlers, and tests are public on GitHub:
            </p>

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#EDE5D9] bg-[#FAF7F0] px-4 py-2.5 text-xs font-mono">
              <a
                href={GITHUB_REPO_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="text-[#D46320] hover:underline break-all inline-flex items-center gap-1.5 font-semibold"
              >
                <span>{GITHUB_CLONE_URL}</span>
                <ExternalLink className="h-3.5 w-3.5 shrink-0" />
              </a>

              <button
                type="button"
                onClick={handleCopyClone}
                className="inline-flex items-center gap-1 text-xs font-sans font-semibold text-[#736B63] hover:text-[#24211F] transition-colors cursor-pointer shrink-0"
              >
                {copiedClone ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                    <span className="text-emerald-600">Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    <span>Copy clone URL</span>
                  </>
                )}
              </button>
            </div>
          </section>

          <hr className="border-[#EDE5D9]" />

          {/* 3. Quick Start */}
          <section
            id={sectionId("quick-start")}
            className="scroll-mt-20 space-y-3.5 text-[14.5px] sm:text-[15px] leading-[1.78] text-[#35302C]"
          >
            <h2 className="text-lg font-bold text-[#24211F] tracking-tight">
              Local Setup
            </h2>

            <p>
              Requires Node.js 18.18+ (or 20+ LTS) and a Firebase project configured in{" "}
              <code className="font-mono text-[13px] bg-[#F5EFE5] px-1.5 py-0.5 rounded text-[#24211F]">
                .env.local
              </code>
              . Cloudflare R2 and Upstash Redis are optional for object storage and distributed rate limiting.
            </p>

            <pre className="rounded-xl bg-[#1C1C23] text-[#F5EFE5] p-4 font-mono text-xs leading-relaxed overflow-x-auto border border-black/15">
              <code>{`git clone ${GITHUB_CLONE_URL}
cd syncshelf
npm install
cp .env.example .env.local
npm run dev`}</code>
            </pre>
          </section>

          <hr className="border-[#EDE5D9]" />

          {/* 4. System Architecture */}
          <section
            id={sectionId("architecture")}
            className="scroll-mt-20 space-y-3.5 text-[14.5px] sm:text-[15px] leading-[1.78] text-[#35302C]"
          >
            <h2 className="text-lg font-bold text-[#24211F] tracking-tight">
              System Architecture
            </h2>

            <p>
              Client views update optimistically and stay synchronized through Cloud Firestore listeners, a local cache layer, and Server-Sent Events (SSE) on public shared links. All writes go through server-side Next.js API routes verified by Firebase Auth and Zod schemas.
            </p>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs sm:text-sm">
                <thead>
                  <tr className="border-b border-[#EDE5D9] text-[#817A72] text-[11px] uppercase tracking-wider">
                    <th className="py-2.5 pr-4 font-bold">Component</th>
                    <th className="py-2.5 font-bold">Implementation</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EDE5D9]/70 text-[#35302C]">
                  <tr>
                    <td className="py-2.5 pr-4 font-semibold text-[#24211F] whitespace-nowrap">
                      Web App
                    </td>
                    <td className="py-2.5">Next.js 15 App Router, React 19, TypeScript, Tailwind CSS</td>
                  </tr>
                  <tr>
                    <td className="py-2.5 pr-4 font-semibold text-[#24211F] whitespace-nowrap">
                      Realtime Sync
                    </td>
                    <td className="py-2.5">Cloud Firestore snapshots + SSE stream for shared links</td>
                  </tr>
                  <tr>
                    <td className="py-2.5 pr-4 font-semibold text-[#24211F] whitespace-nowrap">
                      Auth &amp; Access
                    </td>
                    <td className="py-2.5">Firebase Authentication + server-enforced Viewer/Editor roles</td>
                  </tr>
                  <tr>
                    <td className="py-2.5 pr-4 font-semibold text-[#24211F] whitespace-nowrap">
                      File Uploads
                    </td>
                    <td className="py-2.5">Cloudflare R2 private bucket with presigned SigV4 URLs</td>
                  </tr>
                  <tr>
                    <td className="py-2.5 pr-4 font-semibold text-[#24211F] whitespace-nowrap">
                      Verification
                    </td>
                    <td className="py-2.5">Vitest test suite and strict Zod request validation</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>

          <hr className="border-[#EDE5D9]" />

          {/* 5. Contributing + Resident Cat */}
          <section
            id={sectionId("contributing")}
            className="scroll-mt-20 flex flex-col sm:flex-row sm:items-end justify-between gap-6 text-[14.5px] sm:text-[15px] leading-[1.78] text-[#35302C]"
          >
            <div className="space-y-2.5 flex-1">
              <h2 className="text-lg font-bold text-[#24211F] tracking-tight">
                Contributing
              </h2>
              <p className="text-sm text-[#524B43]">
                Issues, bug fixes, and feature pull requests are welcome on{" "}
                <a
                  href={GITHUB_REPO_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-semibold text-[#D46320] hover:underline"
                >
                  GitHub
                </a>
                . Before opening a PR, run{" "}
                <code className="font-mono text-[12px] bg-[#F5EFE5] px-1.5 py-0.5 rounded text-[#24211F]">
                  npm run typecheck
                </code>{" "}
                and{" "}
                <code className="font-mono text-[12px] bg-[#F5EFE5] px-1.5 py-0.5 rounded text-[#24211F]">
                  npm test
                </code>
                .
              </p>
            </div>

            <div className="shrink-0 self-end sm:self-auto pt-2">
              <SyncShelfCat
                size="lg"
                moods={[
                  "purr~ bench #2 says hi",
                  "wink ✦ zero merge conflicts",
                  "curious! reading docs?",
                  "cozy ♥ mit licensed",
                ]}
                ariaLabel="Interact with the SyncShelf documentation cat"
                title="Hover or click me — hover to blink"
              />
            </div>
          </section>

          {/* Small Document Colophon */}
          <footer className="pt-5 border-t border-[#EDE5D9]/80 flex items-center justify-center sm:justify-between gap-2 text-[11.5px] text-[#817A72]">
            <span className="inline-flex items-center gap-1.5 font-medium">
              <Heart className="h-3 w-3 text-[#EE624E] fill-[#EE624E] shrink-0" aria-hidden="true" />
              <span>Made with love by the last two benches of MCA-B</span>
            </span>
            <span className="hidden sm:inline text-[#AAA197] font-mono text-[11px]">
              syncshelf &bull; mit
            </span>
          </footer>
        </article>
      </div>
    </div>
  );
}
