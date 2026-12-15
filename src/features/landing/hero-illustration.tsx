"use client";

import * as React from "react";
import Link from "next/link";
import { Code2, Link2, Share2, Calendar, Type } from "lucide-react";
import { SyncShelfCat } from "@/components/ui/syncshelf-cat";

export function HeroIllustration() {
  return (
    <div className="relative w-full max-w-[600px] mx-auto select-none pt-6 pb-4">
      {/* Soft warm glow */}
      <div className="absolute -inset-4 bg-gradient-to-tr from-[#FFE4D0]/55 via-[#FFF3D6]/35 to-transparent rounded-full blur-2xl pointer-events-none" />

      {/* Clay Surface App Window Preview matching the real Board Canvas */}
      <div className="clay-surface relative p-4 sm:p-5 space-y-4">
        {/* Mini Top Nav matching BoardTopNav */}
        <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#EDE5D9]">
          <div className="flex items-center gap-2">
            <span className="text-sm font-bold tracking-tight text-[#24211F]">
              syncshelf
            </span>
            <span className="rounded-full bg-[#F5EFE5] border border-[#EDE5D9] px-2.5 py-0.5 text-[10px] font-semibold text-[#736B63]">
              Class Workspace
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            <span className="hidden sm:inline-flex items-center gap-1 rounded-full bg-[#F5EFE5] px-2.5 py-1 text-[10px] font-semibold text-[#736B63]">
              <Calendar className="h-3 w-3 text-[#F58B35]" />
              Calendar
            </span>
            <Link
              href="/register"
              className="clay-btn-primary h-7 px-3 text-[10px] font-bold inline-flex items-center gap-1"
            >
              <Share2 className="h-2.5 w-2.5" />
              <span>Share</span>
            </Link>
          </div>
        </div>

        {/* 3 Mini Content Shelves matching BoardLane + shelf-colored cats */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-5">
          {/* Shelf 1: Text */}
          <div className="relative rounded-2xl bg-[#F2ECE3]/85 border border-[#E7E0D2] p-2.5 space-y-2">
            <div className="hidden sm:block absolute -top-[30px] right-2 z-20">
              <SyncShelfCat
                size="sm"
                palette={{
                  body: "#F59E56",
                  ear: "#E88235",
                  earInner: "#FFE8D6",
                  stripe: "#B65C1A",
                  cheek: "#EE624E",
                  tail: "#E88235",
                }}
                showBubble={false}
              />
            </div>
            <div className="flex items-center gap-1.5">
              <span className="h-5 w-5 rounded-full bg-[#FFE8D6] text-[#A65E26] flex items-center justify-center">
                <Type className="h-2.5 w-2.5" />
              </span>
              <span className="text-[11px] font-bold text-[#24211F]">Text</span>
            </div>
            <div className="rounded-xl bg-[#FFFEFA] border border-[#EEE7DB] p-2.5 space-y-1 shadow-2xs">
              <div className="text-[11px] font-semibold text-[#24211F]">
                Lab assignment notes
              </div>
              <p className="text-[10px] text-[#736B63] line-clamp-2">
                Bench #2 edit access enabled — update steps live.
              </p>
            </div>
          </div>

          {/* Shelf 2: Codes */}
          <div className="relative rounded-2xl bg-[#F2ECE3]/85 border border-[#E7E0D2] p-2.5 space-y-2">
            <div className="hidden sm:block absolute -top-[30px] right-2 z-20">
              <SyncShelfCat
                size="sm"
                palette={{
                  body: "#A774CC",
                  ear: "#8A56AC",
                  earInner: "#EEE4F5",
                  stripe: "#5F347D",
                  cheek: "#E06C9F",
                  tail: "#8A56AC",
                }}
                showBubble={false}
              />
            </div>
            <div className="flex items-center gap-1.5">
              <span className="h-5 w-5 rounded-full bg-[#EEE4F5] text-[#8A56AC] flex items-center justify-center">
                <Code2 className="h-2.5 w-2.5" />
              </span>
              <span className="text-[11px] font-bold text-[#24211F]">Codes</span>
            </div>
            <div className="rounded-xl bg-[#1C1C23] border border-white/10 p-2.5 text-white space-y-1 shadow-sm">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-mono text-gray-300">quicksort.py</span>
                <span className="rounded bg-blue-500/25 px-1 py-0.5 text-[8px] font-mono font-bold text-blue-300">
                  PY
                </span>
              </div>
              <pre className="font-mono text-[9.5px] text-gray-300 leading-snug overflow-hidden">
                <code>{`def sync(items):\n  return sorted(items)`}</code>
              </pre>
            </div>
          </div>

          {/* Shelf 3: Links */}
          <div className="relative rounded-2xl bg-[#F2ECE3]/85 border border-[#E7E0D2] p-2.5 space-y-2">
            <div className="hidden sm:block absolute -top-[30px] right-2 z-20">
              <SyncShelfCat
                size="sm"
                palette={{
                  body: "#E6A83A",
                  ear: "#D48B28",
                  earInner: "#FFF3D6",
                  stripe: "#9C6414",
                  cheek: "#EE624E",
                  tail: "#D48B28",
                }}
                showBubble={false}
              />
            </div>
            <div className="flex items-center gap-1.5">
              <span className="h-5 w-5 rounded-full bg-[#FFF3D6] text-[#D48B28] flex items-center justify-center">
                <Link2 className="h-2.5 w-2.5" />
              </span>
              <span className="text-[11px] font-bold text-[#24211F]">Links</span>
            </div>
            <div className="rounded-xl bg-[#FFFEFA] border border-[#EEE7DB] p-2.5 space-y-1.5 shadow-2xs">
              <div className="text-[11px] font-semibold text-[#24211F] truncate">
                GitHub Repo
              </div>
              <div className="text-[9.5px] font-mono text-[#D48B28] truncate">
                github.com/GeorgeShaijuu/syncshelf
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
