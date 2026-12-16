"use client";

import * as React from "react";
import Link from "next/link";
import { Check, GitBranch, ExternalLink, Heart } from "lucide-react";

export function PricingAndAbout() {
  return (
    <section
      id="open-source"
      className="relative z-10 pb-5 pt-5 sm:pb-8 sm:pt-8 max-w-7xl mx-auto px-4 sm:px-8 lg:px-10 select-none"
    >
      <div className="clay-surface p-7 sm:p-12 max-w-5xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
        {/* Left: Open Source & Free Forever */}
        <div className="lg:col-span-7 space-y-4">
          <div className="inline-flex items-center gap-2 text-xs font-bold tracking-widest text-[#F58B35] uppercase">
            <span>FREE &amp; OPEN SOURCE</span>
            <span className="text-[#AAA197]">&bull;</span>
            <span className="text-[#817A72]">MIT LICENSE</span>
          </div>

          <h2 className="text-2xl sm:text-3xl font-extrabold text-[#24211F] tracking-tight leading-snug">
            Built in class. Shared with everyone.
          </h2>

          <p className="text-sm text-[#736B63] leading-relaxed">
            SyncShelf is free to use and open source. Spin up your own workspace right away or clone the repository to self-host and build on top of it.
          </p>

          <div className="flex flex-wrap items-center gap-3 pt-2">
            <Link href="/register">
              <button
                type="button"
                className="clay-btn-primary h-10 px-6 text-xs font-bold cursor-pointer"
              >
                Create Free Workspace
              </button>
            </Link>
            <a
              href="https://github.com/GeorgeShaijuu/syncshelf"
              target="_blank"
              rel="noopener noreferrer"
              className="clay-btn-secondary h-10 px-5 text-xs font-bold inline-flex items-center gap-1.5"
            >
              <GitBranch className="h-3.5 w-3.5 text-[#F58B35]" />
              <span>Clone on GitHub</span>
              <ExternalLink className="h-3 w-3 opacity-60" />
            </a>
          </div>
        </div>

        {/* Right: Highlights Checklist */}
        <div className="lg:col-span-5 rounded-2xl bg-[#FAF7F0] border border-[#EDE5D9] p-5 sm:p-6 space-y-3 text-xs sm:text-sm text-[#35302C]">
          {[
            "7 dedicated shelves + Focus Mode",
            "Instant optimistic sync & live SSE sharing",
            "Viewer & Editor link access controls",
            "Month, Week & Day Calendar views",
            "25 MB private Cloudflare R2 file uploads",
          ].map((item) => (
            <div key={item} className="flex items-center gap-2.5">
              <span className="h-5 w-5 rounded-full bg-[#FFE4D0] text-[#F58B35] flex items-center justify-center shrink-0">
                <Check className="h-3 w-3 stroke-[2.5]" />
              </span>
              <span className="font-medium">{item}</span>
            </div>
          ))}

          <div className="pt-2 border-t border-[#EDE5D9] flex items-center gap-1.5 text-[11px] text-[#817A72]">
            <Heart className="h-3 w-3 text-[#EE624E] fill-[#EE624E]" />
            <span>Open source under the MIT License</span>
          </div>
        </div>
      </div>
    </section>
  );
}
